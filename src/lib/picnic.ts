// Picnic through the `picnic` edge function (the Picnic login stays on the server): linking the account, and
// Bestellen, which puts a delivery's Picnic basket in the Picnic cart.
import { supabase } from './supabase'

export const PICNIC_APP = 'https://picnic.app/nl/'

type Call = { action: 'unlink' } | { action: 'send'; delivery_id: string }
  | { action: 'link'; email: string; password: string } | { action: 'send_code'; channel: 'SMS' | 'EMAIL' } | { action: 'verify_code'; code: string }

// Picnic blocks an account for an hour or two after too many requests, and every request during
// a block makes it longer. The server pauses the household for 2 hours after a block; this phone also stays
// quiet that long, so it doesn't even ask.
const PAUSE_KEY = 'picnic-pause-until'
const PAUSE_MS = 2 * 3600_000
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

export const picnic = {
  /** Bestellen: the delivery's Picnic basket into the Picnic cart (on top of what is already there). */
  async send(hh: string, deliveryId: string) {
    // A long basket goes in parts (the server stops before its time limit); at most 3 parts.
    // It also takes out what an earlier Bestellen put in that this list no longer needs (removed).
    let sent = 0, removed = 0
    for (let part = 0; part < 3; part++) {
      const r = await call<{ sent: number; removed?: number; more: number }>(hh, { action: 'send', delivery_id: deliveryId })
      sent += r.sent; removed += r.removed ?? 0
      if (!r.more) return { sent, removed }
    }
    throw new Error('picnic_error')
  },
  link: (hh: string, email: string, password: string) => call<{ linked?: boolean; needs_code?: boolean }>(hh, { action: 'link', email, password }),
  sendCode: (hh: string, channel: 'SMS' | 'EMAIL') => call(hh, { action: 'send_code', channel }),
  verifyCode: (hh: string, code: string) => call(hh, { action: 'verify_code', code }),
  unlink: (hh: string) => call(hh, { action: 'unlink' }),
}

/** Dutch lines for the function's error codes. */
export const PICNIC_ERRORS = {
  picnic_busy: 'Picnic laat ons even niet binnen. Probeer het over een paar uur opnieuw.',
  picnic_login_expired: 'De koppeling met Picnic is verlopen. Koppel Picnic opnieuw onder Huishouden.',
  picnic_not_linked: 'Picnic is nog niet gekoppeld.',
  picnic_sending: 'Je mandje gaat al naar Picnic. Even geduld.',
  picnic_wrong_login: 'Dat e-mailadres of wachtwoord klopt niet bij Picnic.',
  picnic_wrong_code: 'Die code klopt niet. Kijk nog eens of vraag een nieuwe aan.',
  picnic_code_expired: 'Dat duurde te lang. Begin opnieuw met je e-mailadres en wachtwoord.',
}
