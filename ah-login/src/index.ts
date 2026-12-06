// AH login relay. Albert Heijn only hands its login code to its own phone app (appie://login-exit?code=…),
// so a web app cannot receive it. This Worker shows AH's real login page on our own address, adds the
// app's installation id that AH asks for, catches the code and hands it straight to our Supabase server,
// which swaps it for the household's AH key. The key never passes through here.
//
// What it will and will not do:
// - It only relays to login.ah.nl, and only for a browser that came through a one-time link the app made
//   for a signed-in household member (/s/<id>, checked with our server, valid 15 minutes, used once).
// - It stores nothing and logs no request or response bodies (which is where the password is).
// - Only the session cookies AH sets for its own login page are kept, in the person's own browser.

const AH = 'https://login.ah.nl'
const CLIENT = 'appie-ios'
const AUTHORIZE = `/secure/oauth/authorize?client_id=${CLIENT}&response_type=code&redirect_uri=appie://login-exit`
const SID = 'ahl_sid'   // our cookie: which one-time link this browser came with
const IID = 'ahl_iid'   // our cookie: the installation id for this login
const CODE_RE = /appie:(?:\\?\/){2}login-exit\?([^"'\s;<>\\]*(?:\\u0026[^"'\s;<>\\]*)*)/
const TEXT = /text\/|json|javascript|x-component/
const DROP_REQUEST = /^(host|cookie|cf-|x-forwarded-|x-real-ip|true-client-ip|cdn-loop)/i
const DROP_RESPONSE = /^(content-encoding|content-length|content-security-policy|set-cookie|location|transfer-encoding|connection|alt-svc|nel|report-to)$/i

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const origin = url.origin
    try {
      // 1. The link from the app: check it, remember it in a cookie and start AH's login.
      const start = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{30,80})$/)
      if (start) {
        const sid = start[1]
        if (!(await linkApi(env, { action: 'check', sid })).ok) return page(410, 'Deze link is verlopen of al gebruikt. Begin opnieuw in de app.')
        const res = new Response(null, { status: 302, headers: { Location: AUTHORIZE, 'Cache-Control': 'no-store' } })
        res.headers.append('Set-Cookie', cookie(SID, sid))
        res.headers.append('Set-Cookie', cookie(IID, crypto.randomUUID().toUpperCase()))
        return res
      }
      if (url.pathname === '/done') return Response.redirect(`${env.APP_URL}?ah=${url.searchParams.get('r') === 'ok' ? 'ok' : 'fout'}`, 302)
      if (url.pathname === '/' ) return page(200, 'Dit is de AH-koppeling van Hello Klaver. Begin in de app onder Huishouden.')

      // 2. Everything else is AH's login page, but only for a browser that came through a valid link.
      const jar = readCookies(req.headers.get('Cookie'))
      const sid = jar.get(SID)
      if (!sid) return page(403, 'Begin de koppeling in de app onder Huishouden.')

      const headers = new Headers()
      for (const [k, v] of req.headers) if (!DROP_REQUEST.test(k)) headers.set(k, v.replaceAll(origin, AH))
      const ahCookies = [...jar].filter(([k]) => k !== SID && k !== IID).map(([k, v]) => `${k}=${v}`).join('; ')
      if (ahCookies) headers.set('Cookie', ahCookies)
      if (url.pathname === '/secure/oauth/authorize') headers.set('x-fraud-detection-installation-id', jar.get(IID) ?? crypto.randomUUID().toUpperCase())

      const upstream = await fetch(AH + url.pathname + url.search, {
        method: req.method, headers, redirect: 'manual',
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer(),
      })

      // 3. AH sends the code either as a redirect to its app, or inside the page data of /login/ingelogd.
      const location = upstream.headers.get('Location')
      if (location?.startsWith('appie:')) {
        const ok = await finish(env, sid, location)
        return done(origin, ok)
      }

      const out = new Headers()
      for (const [k, v] of upstream.headers) if (!DROP_RESPONSE.test(k)) out.set(k, v)
      out.set('Cache-Control', 'no-store')
      if (location) out.set('Location', location.replace(AH, origin))
      for (const c of upstream.headers.getSetCookie()) out.append('Set-Cookie', c.replace(/;\s*Domain=[^;]*/i, ''))

      const type = upstream.headers.get('Content-Type') ?? ''
      if (!TEXT.test(type) || req.method === 'HEAD') return new Response(upstream.body, { status: upstream.status, headers: out })
      let text = await upstream.text()   // login pages and their scripts: small and bounded
      const m = text.match(CODE_RE)
      if (m) {
        const ok = await finish(env, sid, m[0])
        text = text.replace(new RegExp(CODE_RE.source, 'g'), `${origin}/done?r=${ok ? 'ok' : 'fout'}`)
        for (const c of clearOurCookies()) out.append('Set-Cookie', c)
      }
      return new Response(text.replaceAll(AH, origin), { status: upstream.status, headers: out })
    } catch (e) {
      console.error(JSON.stringify({ msg: 'relay failed', path: url.pathname, error: String(e) }))
      return page(502, 'Albert Heijn reageert even niet. Probeer het straks opnieuw vanuit de app.')
    }
  },
} satisfies ExportedHandler<Env>

/** Hands the code to our server, which swaps it for the household's key. */
async function finish(env: Env, sid: string, appieUrl: string): Promise<boolean> {
  const query = appieUrl.slice(appieUrl.indexOf('?') + 1).replaceAll('\\u0026', '&')
  const code = new URLSearchParams(query).get('code')
  if (!code) return false
  const r = await linkApi(env, { action: 'finish', sid, code })
  if (!r.ok) console.error(JSON.stringify({ msg: 'finish failed', error: r.error ?? 'unknown' }))
  return !!r.ok
}

async function linkApi(env: Env, body: Record<string, string>): Promise<{ ok?: boolean; error?: string }> {
  const r = await fetch(env.LINK_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return r.json<{ ok?: boolean; error?: string }>().catch(() => ({ ok: false, error: `status ${r.status}` }))
}

function done(origin: string, ok: boolean) {
  const res = new Response(null, { status: 302, headers: { Location: `${origin}/done?r=${ok ? 'ok' : 'fout'}`, 'Cache-Control': 'no-store' } })
  for (const c of clearOurCookies()) res.headers.append('Set-Cookie', c)
  return res
}

const cookie = (name: string, value: string) => `${name}=${value}; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Lax`
const clearOurCookies = () => [SID, IID].map((n) => `${n}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`)

function readCookies(header: string | null) {
  const jar = new Map<string, string>()
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim())
  }
  return jar
}

function page(status: number, text: string) {
  const html = `<!doctype html><html lang="nl"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Albert Heijn koppelen</title>
<body style="font-family:system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#14231a"><h1 style="font-size:1.3rem">Albert Heijn koppelen</h1><p>${text}</p></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}
