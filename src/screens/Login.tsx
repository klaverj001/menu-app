import { useState } from 'react'
import { supabase } from '../lib/supabase'
import InstallHint from '../components/InstallHint'

// Login with a 6-digit code from email (no password). A code instead of a link,
// because on iPhone a link opens Safari, not the app on the home screen.
export default function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } })
    setBusy(false)
    if (error) setError(error.message)
    else setSent(true)
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setError('That code did not work. Check the newest email, or send a new code.')
  }

  return (
    <main className="app">
      <div className="center">
        <div className="stack" style={{ width: '100%', maxWidth: 380, gap: 16 }}>
          <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" style={{ margin: '0 auto' }} />
          <h1>Menu</h1>
          <p className="muted">Your weekly menu, recipes and groceries, planned by Claude.</p>
          {!sent ? (
            <form className="stack" onSubmit={send}>
              <input type="email" required autoComplete="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send me a login code'}</button>
            </form>
          ) : (
            <form className="stack" onSubmit={verify}>
              <p>We emailed a code to <b>{email}</b>.</p>
              <input type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" maxLength={8}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              <button className="btn" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Log in'}</button>
              <button type="button" className="btn ghost" onClick={() => { setSent(false); setCode('') }}>Use another email</button>
            </form>
          )}
          {error && <p className="error">{error}</p>}
          <InstallHint />
        </div>
      </div>
    </main>
  )
}
