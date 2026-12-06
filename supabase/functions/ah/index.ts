// Albert Heijn for the app: link a household's AH account, keep its key fresh, and send our basket to the
// household's AH list ("Bestellen"). The key lives in store_links (service role only) and never reaches a
// phone or the login relay. Ordering itself is not possible here on purpose: people pick a delivery slot
// and order in the AH app themselves.
//
// Actions
//   start        (signed-in member)  a one-time link to the AH login relay, valid 15 minutes
//   check        (login relay)       is this one-time link still valid?
//   finish       (login relay)       swap AH's one-time code for the household's key
//   unlink       (signed-in member)  forget the key
//   send         (signed-in member)  put our basket on the AH list, then empty our basket
//   refresh_all  (nightly cron)      renew keys that run out within two days
// The relay actions need no login: the one-time link id (256 random bits, used once) is the permission.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const RELAY = 'https://ah-login.ah-login.workers.dev'
const AH = 'https://api.ah.nl'
const CLIENT = 'appie-ios'
const AH_HEADERS = { 'User-Agent': 'Appie/9.28 (iPhone17,3; iPhone; CPU OS 26_1 like Mac OS X)', 'x-client-name': CLIENT, 'x-client-version': '9.28', 'x-application': 'AHWEBSHOP', Accept: 'application/json', 'Content-Type': 'application/json' }
const LINK_MINUTES = 15
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }

class Fail extends Error { constructor(public code: string, public status = 400) { super(code) } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

type Tokens = { access_token: string; refresh_token: string; expires_in?: number }
type Link = { household_id: string; access_token: string; refresh_token: string; expires_at: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const body = await req.json().catch(() => ({}))
    const action = String(body.action ?? '')

    // ---------------------------------------------------------------- called by the login relay / cron
    if (action === 'check') return json({ ok: !!(await pendingLink(db, String(body.sid ?? ''))) })
    if (action === 'finish') {
      const p = await pendingLink(db, String(body.sid ?? ''))
      if (!p) throw new Fail('link_expired')
      await db.from('link_starts').delete().eq('sid', p.sid)   // used once, whatever happens next
      const tokens = await ahToken('/mobile-auth/v1/auth/token', { clientId: CLIENT, code: String(body.code ?? '') })
      await saveTokens(db, p.household_id, tokens, p.user_id)
      await db.from('households').update({ ah_linked: true }).eq('id', p.household_id)
      return json({ ok: true })
    }
    if (action === 'refresh_all') {
      const soon = new Date(Date.now() + 2 * 86_400_000).toISOString()
      const { data } = await db.from('store_links').select('household_id, access_token, refresh_token, expires_at').eq('store', 'ah').lt('expires_at', soon)
      let renewed = 0
      for (const l of (data ?? []) as Link[]) { if (await renew(db, l).catch(() => null)) renewed++ }
      return json({ ok: true, renewed })
    }

    // ---------------------------------------------------------------- called by a signed-in member
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
    const { data: u } = await db.auth.getUser(jwt)
    if (!u?.user) throw new Fail('not_signed_in', 401)
    const hh = String(body.household_id ?? '')
    const { data: member } = await db.from('household_members').select('user_id').eq('household_id', hh).eq('user_id', u.user.id).maybeSingle()
    if (!member) throw new Fail('not_allowed', 403)

    if (action === 'start') {
      await db.from('link_starts').delete().eq('household_id', hh)
      const sid = randomId()
      const { error } = await db.from('link_starts').insert({ sid, household_id: hh, store: 'ah', user_id: u.user.id })
      if (error) throw error
      return json({ url: `${RELAY}/s/${sid}` })
    }
    if (action === 'unlink') {
      await db.from('store_links').delete().eq('household_id', hh).eq('store', 'ah')
      await db.from('households').update({ ah_linked: false }).eq('id', hh)
      return json({ ok: true })
    }
    if (action === 'send') return json(await send(db, hh))
    throw new Fail('bad_action')
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code }, e.status)
    console.error(String(e))
    return json({ error: 'server_error' }, 500)
  }
})

async function pendingLink(db: SupabaseClient, sid: string) {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(sid)) return null
  const since = new Date(Date.now() - LINK_MINUTES * 60_000).toISOString()
  const { data } = await db.from('link_starts').select('sid, household_id, user_id').eq('sid', sid).gt('created_at', since).maybeSingle()
  return data as { sid: string; household_id: string; user_id: string } | null
}

/** 32 random bytes, URL-safe. */
function randomId() {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function ahToken(path: string, body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(AH + path, { method: 'POST', headers: AH_HEADERS, body: JSON.stringify(body) })
  const t = await r.json().catch(() => null)
  if (!r.ok || !t?.access_token || !t?.refresh_token) throw new Fail(path.endsWith('refresh') ? 'ah_login_expired' : 'ah_link_failed', 502)
  return t
}

async function saveTokens(db: SupabaseClient, hh: string, t: Tokens, linkedBy?: string) {
  const row: Record<string, unknown> = {
    household_id: hh, store: 'ah', access_token: t.access_token, refresh_token: t.refresh_token,
    expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(),
  }
  if (linkedBy) { row.linked_by = linkedBy; row.linked_at = new Date().toISOString() }
  const { error } = await db.from('store_links').upsert(row)
  if (error) throw error
}

/** AH replaces the refresh key on every renewal, so the new pair is saved right away. */
async function renew(db: SupabaseClient, l: Link) {
  try {
    const t = await ahToken('/mobile-auth/v1/auth/token/refresh', { clientId: CLIENT, refreshToken: l.refresh_token })
    await saveTokens(db, l.household_id, t)
    return t.access_token
  } catch (e) {
    if (e instanceof Fail && e.code === 'ah_login_expired') {
      await db.from('store_links').delete().eq('household_id', l.household_id).eq('store', 'ah')
      await db.from('households').update({ ah_linked: false }).eq('id', l.household_id)
    }
    throw e
  }
}

async function accessToken(db: SupabaseClient, hh: string) {
  const { data } = await db.from('store_links').select('household_id, access_token, refresh_token, expires_at').eq('household_id', hh).eq('store', 'ah').maybeSingle()
  const l = data as Link | null
  if (!l) throw new Fail('ah_not_linked')
  return Date.parse(l.expires_at) - Date.now() < 86_400_000 ? await renew(db, l) : l.access_token
}

async function graphql(token: string, query: string, variables: Record<string, unknown> = {}) {
  const r = await fetch(`${AH}/graphql`, { method: 'POST', headers: { ...AH_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables }) })
  if (r.status === 401) throw new Fail('ah_login_expired', 401)
  const j = await r.json().catch(() => null)
  if (!r.ok || !j || j.errors?.length) { console.error('ah graphql', r.status, JSON.stringify(j?.errors ?? '').slice(0, 300)); throw new Fail('ah_error', 502) }
  return j.data
}

/** Our basket onto the AH list ("Mijn lijst"), on top of what is already there; then our basket is empty. */
async function send(db: SupabaseClient, hh: string) {
  const { data: lines, error } = await db.from('basket_items').select('product_id, count').eq('household_id', hh).eq('store', 'ah')
  if (error) throw error
  if (!lines?.length) return { sent: 0 }
  const token = await accessToken(db, hh)

  const list = await graphql(token, 'query Basket { basket { itemsInList { quantity product { id } } } }')
  const have = new Map<number, number>()
  for (const it of list?.basket?.itemsInList ?? []) if (it?.product?.id) have.set(Number(it.product.id), Number(it.quantity) || 0)

  const add: { id: number; quantity: number }[] = []
  const update: { id: number; quantity: number }[] = []
  for (const l of lines) {
    const id = Number(l.product_id)
    if (have.has(id)) update.push({ id, quantity: have.get(id)! + l.count })
    else add.push({ id, quantity: l.count })
  }
  if (add.length) await graphql(token, 'mutation Add($items: [BasketMutation!]!) { basketItemsAdd(items: $items) { status } }', { items: add })
  if (update.length) await graphql(token, 'mutation Upd($items: [BasketMutation!]!) { basketItemsUpdate(items: $items) { status } }', { items: update })

  await db.from('basket_items').delete().eq('household_id', hh).eq('store', 'ah')
  return { sent: lines.reduce((n, l) => n + l.count, 0) }
}
