import { useState } from 'react'
import { supabase } from '../lib/supabase'
import InstallHint from '../components/InstallHint'

// Email + password. (The free Supabase plan sends only sign-in *links*, and on iPhone a link
// opens Safari instead of the app on the home screen, so login itself never depends on email.)
// New accounts confirm their email once; that link may open in any browser.
type Mode = 'login' | 'signup' | 'forgot'

export default function Login() {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const redirectTo = `${location.origin}${import.meta.env.BASE_URL}`

  function switchTo(m: Mode) { setMode(m); setError(null); setInfo(null) }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setInfo(null)
    const addr = email.trim()
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email: addr, password })
      if (error) setError(error.message === 'Email not confirmed'
        ? 'Confirm your email first: open the link in the email we sent you, then log in here.'
        : 'Email or password is not right.')
    } else if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email: addr, password, options: { emailRedirectTo: redirectTo } })
      if (error) setError(/database error|not_allowed/i.test(error.message)
        ? 'This email is not invited yet. Ask Jimmy to add it, then try again.'
        : error.message)
      else if (!data.session) setInfo(`We sent a confirmation link to ${addr}. Open it (any browser is fine), then come back here and log in.`)
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(addr, { redirectTo })
      if (error) setError(error.message)
      else setInfo(`If ${addr} has an account, we sent a link to choose a new password.`)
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
            <input type="email" required autoComplete="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
            {mode !== 'forgot' && (
              <input type="password" required minLength={8} placeholder={mode === 'signup' ? 'Choose a password (8+ characters)' : 'Password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            <button className="btn" disabled={busy}>
              {busy ? 'One moment…' : mode === 'login' ? 'Log in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
            </button>
          </form>
          {error && <p className="error">{error}</p>}
          {info && <p className="ok">{info}</p>}
          <div className="stack" style={{ gap: 4 }}>
            {mode !== 'login' && <button className="btn ghost" onClick={() => switchTo('login')}>I have an account: log in</button>}
            {mode !== 'signup' && <button className="btn ghost" onClick={() => switchTo('signup')}>Invited? Create your account</button>}
            {mode === 'login' && <button className="btn ghost small" onClick={() => switchTo('forgot')}>Forgot password</button>}
          </div>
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
