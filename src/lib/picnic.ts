// The household's Picnic basket, through the `picnic` edge function (the Picnic login stays on the server).
import { supabase } from './supabase'

export type Product = { id: string; name: string; unit: string | null; image: string | null; price: number | null }
export type Line = Product & { count: number }
export type Basket = { lines: Line[]; total_cents: number | null; total_count: number }

export const PICNIC_APP = 'https://picnic.app/nl/'

type Call = { action: 'cart' | 'unlink' } | { action: 'search'; term: string } | { action: 'add' | 'remove'; product_id: string; count?: number }
  | { action: 'link'; email: string; password: string } | { action: 'send_code'; channel: 'SMS' | 'EMAIL' } | { action: 'verify_code'; code: string }

// Picnic blocks an account for an hour or two after too many requests, and every request during
// a block makes it longer. So after one "busy" answer the app stays quiet for a while.
const PAUSE_KEY = 'picnic-pause-until'
const PAUSE_MS = 20 * 60_000
export const pausedUntil = () => Number(localStorage.getItem(PAUSE_KEY) ?? 0)

async function call<T>(householdId: string, body: Call): Promise<T> {
  const linking = body.action === 'link' || body.action === 'send_code' || body.action === 'verify_code' || body.action === 'unlink'
  if (!linking && pausedUntil() > Date.now()) throw new Error('picnic_busy')
  const { data, error } = await supabase.functions.invoke('picnic', { body: { household_id: householdId, ...body } })
  if (error) {
    // The function answers {error: code}; surface that code so the screen can say something useful.
    const ctx = (error as { context?: Response }).context
    const code = ctx ? await ctx.json().then((b) => b?.error).catch(() => null) : null
    if (code === 'picnic_busy') localStorage.setItem(PAUSE_KEY, String(Date.now() + PAUSE_MS))
    throw new Error(code ?? error.message)
  }
  return data as T
}

/** The last basket we saw, so the screen opens instantly and doesn't ask Picnic every time. */
const cacheKey = (hh: string) => `picnic-basket-${hh}`
export function cachedBasket(hh: string): { basket: Basket; at: number } | null {
  try { return JSON.parse(localStorage.getItem(cacheKey(hh)) ?? 'null') } catch { return null }
}
export function saveBasket(hh: string, basket: Basket) {
  localStorage.setItem(cacheKey(hh), JSON.stringify({ basket, at: Date.now() }))
}

export const picnic = {
  basket: (hh: string) => call<Basket>(hh, { action: 'cart' }),
  search: (hh: string, term: string) => call<{ items: Product[] }>(hh, { action: 'search', term }).then((r) => r.items),
  add: (hh: string, id: string, count = 1) => call<Basket>(hh, { action: 'add', product_id: id, count }),
  remove: (hh: string, id: string, count = 1) => call<Basket>(hh, { action: 'remove', product_id: id, count }),
  link: (hh: string, email: string, password: string) => call<{ linked?: boolean; needs_code?: boolean }>(hh, { action: 'link', email, password }),
  sendCode: (hh: string, channel: 'SMS' | 'EMAIL') => call(hh, { action: 'send_code', channel }),
  verifyCode: (hh: string, code: string) => call(hh, { action: 'verify_code', code }),
  unlink: (hh: string) => call(hh, { action: 'unlink' }),
}

/** Dutch lines for the function's error codes. */
export const PICNIC_ERRORS = {
  picnic_busy: 'Picnic houdt even de deur dicht omdat er te veel verzoeken kwamen. Over een uurtje kun je het mandje weer aanpassen.',
  picnic_login_expired: 'De koppeling met Picnic is verlopen. Koppel Picnic opnieuw onder Huishouden.',
  picnic_not_linked: 'Picnic is nog niet gekoppeld.',
  picnic_wrong_login: 'Dat e-mailadres of wachtwoord klopt niet bij Picnic.',
  picnic_wrong_code: 'Die code klopt niet. Kijk nog eens of vraag een nieuwe aan.',
  picnic_code_expired: 'Dat duurde te lang. Begin opnieuw met je e-mailadres en wachtwoord.',
}
