import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { EyeIcon } from '../components/Icons'
import { Field } from '../components/ui'

// One form, one button: logs you in, or (first time, if your email is on the invite list)
// creates your account. Email + password, because the free Supabase plan only emails sign-in
// *links*, and on iPhone a link opens Safari instead of the app on the home screen.
export default function Login() {
  const [forgot, setForgot] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const redirectTo = `${location.origin}${import.meta.env.BASE_URL}`

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setInfo(null)
    const addr = email.trim()
    if (forgot) {
      const { error } = await supabase.auth.resetPasswordForEmail(addr, { redirectTo })
      if (error) setError(friendly(error))
      else setInfo('Check je mail: daar staat een link voor een nieuw wachtwoord.')
      setBusy(false)
      return
    }
    const login = await supabase.auth.signInWithPassword({ email: addr, password })
    if (!login.error) { setBusy(false); return }
    if (login.error.message === 'Email not confirmed') {
      setError('Bevestig eerst je e-mailadres: open de link in je mail en probeer het dan opnieuw.')
      setBusy(false)
      return
    }
    // No account with this password: first time here? Then create it.
    const signup = await supabase.auth.signUp({ email: addr, password, options: { emailRedirectTo: redirectTo } })
    if (signup.error) {
      setError(friendly(signup.error, {
        'already registered': 'Dat wachtwoord klopt niet.',
        'already exists': 'Dat wachtwoord klopt niet.',
        'atabase error': 'Dit e-mailadres is nog niet uitgenodigd. Vraag om een uitnodiging.',
        not_allowed: 'Dit e-mailadres is nog niet uitgenodigd. Vraag om een uitnodiging.',
        'rate limit': 'Even te veel pogingen. Wacht een paar minuten en probeer het opnieuw.',
      }))
    } else if (!signup.data.session) {
      setInfo('Bijna klaar! Open de link in je mail en tik daarna hier weer op Verder.')
    }
    setBusy(false)
  }

  return (
    <main className="login">
      <div className="login-band">
        <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
        <h1>Hello Klaver</h1>
        <p>Jullie weekmenu en boodschappen, vanzelf geregeld. Bestellen doe je met één tik bij Albert Heijn of Picnic.</p>
      </div>
      <div className="login-sheet">
        <form onSubmit={submit}>
          <Field label="E-mailadres">
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {!forgot && (
            <Field label="Wachtwoord" help="Minstens 8 tekens">
              <span className="pw">
                <input type={show ? 'text' : 'password'} required minLength={8} autoComplete="current-password"
                  value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'}><EyeIcon off={show} /></button>
              </span>
            </Field>
          )}
          <button className="btn" disabled={busy}>{busy ? 'Even geduld…' : forgot ? 'Stuur me een link' : 'Verder'}</button>
          {error && <p className="error" role="alert">{error}</p>}
          {info && <p className="ok" aria-live="polite">{info}</p>}
          <button type="button" className="btn ghost" onClick={() => { setForgot(!forgot); setError(null); setInfo(null) }}>
            {forgot ? 'Terug' : 'Wachtwoord vergeten?'}
          </button>
        </form>
      </div>
    </main>
  )
}

/** Shown after opening a password-reset link: choose the new password. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setError(friendly(error))
    else onDone()
  }
  return (
    <main className="app bare">
      <form className="card" style={{ marginTop: 48 }} onSubmit={save}>
        <h1>Nieuw wachtwoord</h1>
        <Field label="Nieuw wachtwoord" help="Minstens 8 tekens">
          <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button className="btn" disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="small muted">Log daarna in met je nieuwe wachtwoord in de app op je beginscherm.</p>
      </form>
    </main>
  )
}
