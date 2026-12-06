import { useState } from 'react'
import { supabase } from '../lib/supabase'
import InstallHint from '../components/InstallHint'

// One form, one button: logs you in, or (first time, if your email is on the invite list)
// creates your account. Email + password, because the free Supabase plan only emails sign-in
// *links*, and on iPhone a link opens Safari instead of the app on the home screen.
export default function Login() {
  const [forgot, setForgot] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
      if (error) setError(error.message)
      else setInfo(`If ${addr} has an account, we sent a link to choose a new password.`)
      setBusy(false)
      return
    }
    const login = await supabase.auth.signInWithPassword({ email: addr, password })
    if (!login.error) { setBusy(false); return }
    if (login.error.message === 'Email not confirmed') {
      setError('Confirm your email first: open the link in the email we sent you, then try again.')
      setBusy(false)
      return
    }
    // No account with this password: first time here? Then create it.
    const signup = await supabase.auth.signUp({ email: addr, password, options: { emailRedirectTo: redirectTo } })
    if (signup.error) {
      setError(/already registered|already exists/i.test(signup.error.message)
        ? 'That password is not right.'
        : /database error|not_allowed/i.test(signup.error.message)
          ? 'This email is not invited. Ask Jimmy to add it.'
          : signup.error.message)
    } else if (!signup.data.session) {
      setInfo(`Almost there: open the link we emailed to ${addr}, then tap Continue again.`)
    }
    setBusy(false)
  }

  return (
    <main className="app">
      <div className="center">
        <div className="stack" style={{ width: '100%', maxWidth: 380, gap: 16 }}>
          <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" style={{ margin: '0 auto' }} />
          <h1>Hello Klaver</h1>
          <p className="muted">Your weekly menu and groceries, sorted automatically.</p>
          <form className="stack" onSubmit={submit}>
            <input type="email" required autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            {!forgot && (
              <input type="password" required minLength={8} placeholder="Password (8+ characters)"
                autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            <button className="btn" disabled={busy}>{busy ? 'One moment…' : forgot ? 'Send reset link' : 'Continue'}</button>
          </form>
          {error && <p className="error">{error}</p>}
          {info && <p className="ok">{info}</p>}
          <button className="btn ghost small" onClick={() => { setForgot(!forgot); setError(null); setInfo(null) }}>
            {forgot ? 'Back' : 'Forgot password'}
          </button>
          <InstallHint />
        </div>
      </div>
    </main>
  )
}

/** Shown after opening a password-reset link: choose the new password. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) setError(error.message)
    else onDone()
  }
  return (
    <main className="app">
      <div className="center">
        <form className="stack" style={{ width: '100%', maxWidth: 380 }} onSubmit={save}>
          <h1>New password</h1>
          <input type="password" required minLength={8} autoComplete="new-password" placeholder="New password (8+ characters)"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn">Save password</button>
          {error && <p className="error">{error}</p>}
          <p className="small muted">Then log in with it in the Hello Klaver app on your home screen.</p>
        </form>
      </div>
    </main>
  )
}
