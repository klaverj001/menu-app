// Picnic for the app: link a household's Picnic account, show its basket, search, add and remove, and
// "Bestellen": put a delivery's Picnic basket in the Picnic cart.
// The Picnic session token lives in picnic_links (service role only) and never reaches the phone.
// Passwords are only passed through to Picnic's login (as Picnic's own md5 secret), never stored.
// Ordering is NOT possible here on purpose: people pick a slot and order in the Picnic app themselves.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { crypto as stdCrypto } from 'jsr:@std/crypto@1'
import { encodeHex } from 'jsr:@std/encoding@1/hex'

const PICNIC = 'https://storefront-prod.nl.picnicinternational.com/api/15'
const PICNIC_HEADERS = { 'x-picnic-agent': '30100;1.206.1-#15408', 'x-picnic-did': '598F770380CA54B6', 'User-Agent': 'okhttp/4.9.0', 'Content-Type': 'application/json; charset=UTF-8' }
const IMG = 'https://storefront-prod.nl.picnicinternational.com/static/images'
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }

type Product = { id: string; name: string; unit: string | null; image: string | null; price: number | null }
type Line = Product & { count: number }
class Fail extends Error { constructor(public code: string, public status = 400) { super(code) } }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const image = (id?: string | null) => (id ? `${IMG}/${id}/small.png` : null)
const md5 = async (s: string) => encodeHex(await stdCrypto.subtle.digest('MD5', new TextEncoder().encode(s)))

/** One Picnic request. Returns the parsed body (null for an empty 204) and the session token Picnic sent back. */
async function picnicFetch(method: 'GET' | 'POST', path: string, token: string | null, data?: unknown) {
  const headers: Record<string, string> = { ...PICNIC_HEADERS }
  if (token) headers['x-picnic-auth'] = token
  const res = await fetch(PICNIC + path, { method, headers, body: data ? JSON.stringify(data) : undefined })
  const text = await res.text()
  let body: any = null
  if (text) {
    try { body = JSON.parse(text) } catch {
      // Picnic's HTML 403 page: it is throttling this account for a while. Log enough to tell why.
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
    const action = String(body.action ?? 'cart')

    // ------------------------------------------------------------ linking
    async function linked(token: string) {
      await admin.from('picnic_links').upsert({ household_id: hh, auth_token: token, linked_by: u!.user!.id, linked_at: new Date().toISOString() })
      await admin.from('picnic_pending').delete().eq('household_id', hh)
      await admin.from('households').update({ picnic_linked: true }).eq('id', hh)
      return json({ linked: true })
    }
    if (action === 'link') {
      const email = String(body.email ?? '').trim()
      const password = String(body.password ?? '')
      if (!email || !password) throw new Fail('picnic_wrong_login')
      const r = await picnicFetch('POST', '/user/login', null, { key: email, secret: await md5(password), client_id: 30100 })
      const code = r.body?.error?.code
      if (code === 'AUTH_INVALID_CRED' || code === 'AUTH_ERROR' || r.res.status === 401) throw new Fail('picnic_wrong_login', 401)
      if (!r.token) throw new Fail('picnic_error', 502)
      if (r.body?.second_factor_authentication_required) {
        await admin.from('picnic_pending').upsert({ household_id: hh, auth_token: r.token, created_at: new Date().toISOString() })
        return json({ needs_code: true })
      }
      return linked(r.token)
    }
    if (action === 'send_code' || action === 'verify_code') {
      const { data: p } = await admin.from('picnic_pending').select('auth_token, created_at').eq('household_id', hh).maybeSingle()
      if (!p || Date.now() - Date.parse(p.created_at) > 15 * 60_000) throw new Fail('picnic_code_expired')
      const r = action === 'send_code'
        ? await picnicFetch('POST', '/user/2fa/generate', p.auth_token, { channel: body.channel === 'EMAIL' ? 'EMAIL' : 'SMS' })
        : await picnicFetch('POST', '/user/2fa/verify', p.auth_token, { otp: String(body.code ?? '').trim() })
      if (r.body?.error?.code || !r.res.ok) throw new Fail(action === 'verify_code' ? 'picnic_wrong_code' : 'picnic_error')
      if (action === 'send_code') return json({ sent: true })
      return linked(r.token ?? p.auth_token)
    }
    if (action === 'unlink') {
      await admin.from('picnic_links').delete().eq('household_id', hh)
      await admin.from('picnic_pending').delete().eq('household_id', hh)
      await admin.from('households').update({ picnic_linked: false }).eq('id', hh)
      return json({ linked: false })
    }

    // ------------------------------------------------------------ basket and search
    const { data: link } = await admin.from('picnic_links').select('auth_token').eq('household_id', hh).maybeSingle()
    if (!link) throw new Fail('picnic_not_linked')
    let token = link.auth_token as string
    async function call(method: 'GET' | 'POST', path: string, data?: unknown) {
      const r = await picnicFetch(method, path, token, data)
      if (r.token && r.token !== token) { token = r.token; await admin.from('picnic_links').update({ auth_token: token }).eq('household_id', hh) }
      const code = r.body?.error?.code
      if (code === 'AUTH_ERROR' || code === 'AUTH_INVALID_CRED' || r.res.status === 401) throw new Fail('picnic_login_expired', 401)
      if (!r.res.ok) throw new Fail('picnic_error', 502)
      return r.body
    }

    if (action === 'search') {
      const term = String(body.term ?? '').trim().slice(0, 80)
      if (!term) return json({ items: [] })
      return json({ items: parseSearch(await call('GET', `/pages/search-page-results?search_term=${encodeURIComponent(term)}`)) })
    }
    if (action === 'send') {
      // Bestellen: the delivery's Picnic basket (delivery_items) into the Picnic cart, on top of what is
      // already there. Calm pace: Picnic blocks bursts. Ordering stays in the Picnic app.
      const did = String(body.delivery_id ?? '')
      const { data: d } = await admin.from('deliveries').select('id').eq('id', did).eq('household_id', hh).neq('status', 'ordered').maybeSingle()
      if (!d) throw new Fail('not_allowed', 403)
      const { data: items } = await admin.from('delivery_items').select('product_id, count').eq('delivery_id', did).eq('store', 'picnic').gt('count', 0)
      const have = new Map(parseCart(await call('GET', '/cart')).lines.map((l) => [l.id, l.count]))
      let sent = 0
      for (const it of items ?? []) {
        const n = Math.min(20, it.count - (have.get(it.product_id) ?? 0))
        if (n <= 0) continue
        await new Promise((r) => setTimeout(r, 1500))
        await call('POST', '/cart/add_product', { product_id: it.product_id, count: n })
        sent += n
      }
      return json({ sent })
    }
    const id = String(body.product_id ?? '')
    const count = Math.max(1, Math.min(20, Number(body.count) || 1))
    let cart
    if (action === 'add') cart = await call('POST', '/cart/add_product', { product_id: id, count })
    else if (action === 'remove') cart = await call('POST', '/cart/remove_product', { product_id: id, count })
    else if (action === 'cart') cart = await call('GET', '/cart')
    else throw new Fail('bad_action')
    return json(parseCart(cart))
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code }, e.status)
    console.error(e)
    return json({ error: 'server_error' }, 500)
  }
})

function parseCart(c: any) {
  const lines: Line[] = []
  for (const line of c?.items ?? []) {
    for (const a of line?.items ?? []) {
      const q = (a.decorators ?? []).find((d: any) => d.type === 'QUANTITY')?.quantity ?? 1
      lines.push({ id: a.id, name: a.name, unit: a.unit_quantity ?? null, image: image(a.image_ids?.[0]), price: line.display_price ?? line.price ?? null, count: q })
    }
  }
  return { lines, total_cents: c?.checkout_total_price ?? c?.total_price ?? null, total_count: c?.total_count ?? lines.reduce((n, l) => n + l.count, 0) }
}

function parseSearch(page: any): Product[] {
  const out: Product[] = []
  const seen = new Set<string>()
  const walk = (n: any) => {
    if (out.length >= 30 || !n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (n.type === 'SELLING_UNIT_TILE' && n.sellingUnit?.id && !seen.has(n.sellingUnit.id)) {
      const s = n.sellingUnit
      seen.add(s.id)
      out.push({ id: s.id, name: s.name, unit: s.unit_quantity ?? null, image: image(s.image_id), price: s.display_price ?? null })
      return
    }
    for (const v of Object.values(n)) walk(v)
  }
  walk(page?.body ?? page)
  return out
}
