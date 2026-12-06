// Picnic for the app: link a household's Picnic account, and "Bestellen": put a delivery's Picnic basket in the
// Picnic cart. Nothing else: no live basket or search, so Picnic only hears from us when someone taps.
// The Picnic session token lives in picnic_links (service role only) and never reaches the phone.
// Passwords are only passed through to Picnic's login (as Picnic's own md5 secret), never stored.
// Ordering is NOT possible here on purpose: people pick a slot and order in the Picnic app themselves.
//
// Picnic blocks an account for an hour or two after bursts (an HTML 403), and every request during a block makes
// it longer. So, per household: its own device id, a calm pace, one Bestellen at a time, and after a block no
// Picnic call at all for PAUSE_MS (stored on the server, so every phone of the household waits).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { crypto as stdCrypto } from 'jsr:@std/crypto@1'
import { encodeHex } from 'jsr:@std/encoding@1/hex'

const PICNIC = 'https://storefront-prod.nl.picnicinternational.com/api/15'
const LEGACY_DEVICE = '598F770380CA54B6'   // links made before each household got its own device id
const HEADERS = { 'x-picnic-agent': '30100;1.206.1-#15408', 'User-Agent': 'okhttp/4.9.0', 'Content-Type': 'application/json; charset=UTF-8' }
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const PACE_MS = 2500            // between two cart changes
const PAUSE_MS = 2 * 3600_000   // after a block
const LOCK_MS = 3 * 60_000      // a Bestellen older than this is considered dead
const BUDGET_MS = 100_000       // stop well before the function's time limit; the app continues in a new call
const MAX_LINES = 60            // never more cart changes than this in one Bestellen

class Fail extends Error { constructor(public code: string, public status = 400) { super(code) } }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const md5 = async (s: string) => encodeHex(await stdCrypto.subtle.digest('MD5', new TextEncoder().encode(s)))
const newDevice = () => encodeHex(crypto.getRandomValues(new Uint8Array(8))).toUpperCase()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One Picnic request. Returns the parsed body (null for an empty 204) and the session token Picnic sent back. */
async function picnicFetch(method: 'GET' | 'POST', path: string, device: string, token: string | null, data?: unknown) {
  const headers: Record<string, string> = { ...HEADERS, 'x-picnic-did': device }
  if (token) headers['x-picnic-auth'] = token
  const res = await fetch(PICNIC + path, { method, headers, body: data ? JSON.stringify(data) : undefined })
  const text = await res.text()
  let body: any = null
  if (text) {
    try { body = JSON.parse(text) } catch {
      console.warn('picnic non-json', method, path.split('?')[0], res.status, text.slice(0, 200).replace(/\s+/g, ' '))
      throw new Fail('picnic_busy', 503)
    }
  }
  return { res, body, token: res.headers.get('x-picnic-auth') }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
    const { data: u } = await admin.auth.getUser(jwt)
    if (!u?.user) throw new Fail('not_signed_in', 401)

    const body = await req.json().catch(() => ({}))
    const hh = String(body.household_id ?? '')
    const { data: member } = await admin.from('household_members').select('user_id').eq('household_id', hh).eq('user_id', u.user.id).maybeSingle()
    if (!member) throw new Fail('not_allowed', 403)
    const action = String(body.action ?? '')

    // ------------------------------------------------------------ linking
    async function linked(token: string, device: string) {
      await admin.from('picnic_links').upsert({ household_id: hh, auth_token: token, device_id: device, linked_by: u!.user!.id,
        linked_at: new Date().toISOString(), paused_until: null, busy_since: null, sent: null })
      await admin.from('picnic_pending').delete().eq('household_id', hh)
      await admin.from('households').update({ picnic_linked: true }).eq('id', hh)
      return json({ linked: true })
    }
    if (action === 'link') {
      const email = String(body.email ?? '').trim()
      const password = String(body.password ?? '')
      if (!email || !password) throw new Fail('picnic_wrong_login')
      const device = newDevice()
      const r = await picnicFetch('POST', '/user/login', device, null, { key: email, secret: await md5(password), client_id: 30100 })
      const code = r.body?.error?.code
      if (code === 'AUTH_INVALID_CRED' || code === 'AUTH_ERROR' || r.res.status === 401) throw new Fail('picnic_wrong_login', 401)
      if (!r.token) throw new Fail('picnic_error', 502)
      if (r.body?.second_factor_authentication_required) {
        await admin.from('picnic_pending').upsert({ household_id: hh, auth_token: r.token, device_id: device, created_at: new Date().toISOString() })
        return json({ needs_code: true })
      }
      return linked(r.token, device)
    }
    if (action === 'send_code' || action === 'verify_code') {
      const { data: p } = await admin.from('picnic_pending').select('auth_token, device_id, created_at').eq('household_id', hh).maybeSingle()
      if (!p || Date.now() - Date.parse(p.created_at) > 15 * 60_000) throw new Fail('picnic_code_expired')
      const device = p.device_id ?? LEGACY_DEVICE
      const r = action === 'send_code'
        ? await picnicFetch('POST', '/user/2fa/generate', device, p.auth_token, { channel: body.channel === 'EMAIL' ? 'EMAIL' : 'SMS' })
        : await picnicFetch('POST', '/user/2fa/verify', device, p.auth_token, { otp: String(body.code ?? '').trim() })
      if (r.body?.error?.code || !r.res.ok) throw new Fail(action === 'verify_code' ? 'picnic_wrong_code' : 'picnic_error')
      if (action === 'send_code') return json({ sent: true })
      return linked(r.token ?? p.auth_token, device)
    }
    if (action === 'unlink') {
      await admin.from('picnic_links').delete().eq('household_id', hh)
      await admin.from('picnic_pending').delete().eq('household_id', hh)
      await admin.from('households').update({ picnic_linked: false }).eq('id', hh)
      return json({ linked: false })
    }
    if (action !== 'send') throw new Fail('bad_action')

    // ------------------------------------------------------------ Bestellen
    // The delivery's Picnic basket (delivery_items) into the Picnic cart: only what the cart is still short of, and out
    // what an earlier Bestellen put in that this list no longer needs (picnic_links.sent).
    const did = String(body.delivery_id ?? '')
    const { data: d } = await admin.from('deliveries').select('id').eq('id', did).eq('household_id', hh).neq('status', 'ordered').maybeSingle()
    if (!d) throw new Fail('not_allowed', 403)
    const { data: link } = await admin.from('picnic_links').select('auth_token, device_id, paused_until, sent').eq('household_id', hh).maybeSingle()
    if (!link) throw new Fail('picnic_not_linked')
    if (link.paused_until && Date.parse(link.paused_until) > Date.now()) throw new Fail('picnic_busy', 503)

    // One Bestellen at a time per household (two phones, or a double tap).
    const now = new Date()
    const { data: got } = await admin.from('picnic_links').update({ busy_since: now.toISOString() }).eq('household_id', hh)
      .or(`busy_since.is.null,busy_since.lt.${new Date(now.getTime() - LOCK_MS).toISOString()}`).select('household_id')
    if (!got?.length) throw new Fail('picnic_sending', 409)

    let token = link.auth_token as string
    const device = link.device_id ?? LEGACY_DEVICE
    async function call(method: 'GET' | 'POST', path: string, data?: unknown) {
      const r = await picnicFetch(method, path, device, token, data)
      if (r.token && r.token !== token) { token = r.token; await admin.from('picnic_links').update({ auth_token: token }).eq('household_id', hh) }
      const code = r.body?.error?.code
      if (code === 'AUTH_ERROR' || code === 'AUTH_INVALID_CRED' || r.res.status === 401) throw new Fail('picnic_login_expired', 401)
      if (!r.res.ok) throw new Fail('picnic_error', 502)
      return r.body
    }

    try {
      const { data: items } = await admin.from('delivery_items').select('product_id, count').eq('delivery_id', did).eq('store', 'picnic').gt('count', 0)
      const want = new Map((items ?? []).map((it) => [it.product_id as string, it.count as number]))
      const have = cartCounts(await call('GET', '/cart'))
      // What an earlier Bestellen put in and this list no longer needs comes out first (never more than we put in:
      // what the household added in the Picnic app itself stays).
      const ours = (link.sent ?? {}) as Record<string, number>
      const out = Object.entries(ours).map(([id, n]) => ({ id, n: Math.min(n, have.get(id) ?? 0) - (want.get(id) ?? 0) })).filter((t) => t.n > 0)
      const add = [...want].map(([id, n]) => ({ id, n: Math.min(20, n - (have.get(id) ?? 0)) })).filter((t) => t.n > 0)
      const todo = [...out.map((t) => ({ ...t, path: '/cart/remove_product' })), ...add.map((t) => ({ ...t, path: '/cart/add_product' }))].slice(0, MAX_LINES)
      const started = Date.now()
      let sent = 0, removed = 0
      for (const [i, t] of todo.entries()) {
        if (Date.now() - started > BUDGET_MS) return json({ sent, removed, more: todo.length - i })
        await sleep(PACE_MS)
        await call('POST', t.path, { product_id: t.id, count: t.n })
        if (t.path === '/cart/add_product') sent += t.n; else removed += t.n
      }
      // The cart now holds this list (plus whatever the household added itself): remember it as ours.
      await admin.from('picnic_links').update({ sent: Object.fromEntries(want) }).eq('household_id', hh)
      return json({ sent, removed, more: 0 })
    } catch (e) {
      if (e instanceof Fail && e.code === 'picnic_busy')
        await admin.from('picnic_links').update({ paused_until: new Date(Date.now() + PAUSE_MS).toISOString() }).eq('household_id', hh)
      throw e
    } finally {
      await admin.from('picnic_links').update({ busy_since: null }).eq('household_id', hh)
    }
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code }, e.status)
    console.error(e)
    return json({ error: 'server_error' }, 500)
  }
})

/** product id -> how many are in the Picnic cart now. */
function cartCounts(c: any) {
  const have = new Map<string, number>()
  for (const line of c?.items ?? []) {
    for (const a of line?.items ?? []) {
      const q = (a.decorators ?? []).find((x: any) => x.type === 'QUANTITY')?.quantity ?? 1
      have.set(a.id, (have.get(a.id) ?? 0) + q)
    }
  }
  return have
}
