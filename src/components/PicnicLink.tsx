import { useState } from 'react'
import { friendly } from '../lib/errors'
import { PICNIC_ERRORS, picnic } from '../lib/picnic'
import { Field, Sheet } from './ui'

/** Link a household's own Picnic account: e-mail + password, and the SMS/e-mail code if Picnic asks for one. */
export default function PicnicLink({ householdId, onClose, onLinked }: { householdId: string; onClose: () => void; onLinked: () => void }) {
  const [step, setStep] = useState<'login' | 'channel' | 'code'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await fn() } catch (e) { setError(friendly(e, PICNIC_ERRORS)) } finally { setBusy(false) }
  }
  const login = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    const r = await picnic.link(householdId, email, password)
    setPassword('')
    if (r.needs_code) setStep('channel'); else onLinked()
  }) }
  const send = (channel: 'SMS' | 'EMAIL') => run(async () => { await picnic.sendCode(householdId, channel); setStep('code') })
  const verify = (e: React.FormEvent) => { e.preventDefault(); run(async () => { await picnic.verifyCode(householdId, code); onLinked() }) }

  return (
    <Sheet label="Picnic koppelen" onClose={onClose}>
      <div className="body top stack" style={{ gap: 14 }}>
        <h2>Picnic koppelen</h2>
        {step === 'login' && (
          <form className="stack" style={{ gap: 14 }} onSubmit={login}>
            <p className="muted">Log in met je Picnic-account. Daarna vult de planner jullie Picnic-mandje en kun je het hier aanpassen. Je wachtwoord wordt niet bewaard.</p>
            <Field label="E-mailadres bij Picnic"><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Wachtwoord bij Picnic"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
            <button className="btn block" disabled={busy || !email || !password}>{busy ? 'Even geduld…' : 'Koppelen'}</button>
          </form>
        )}
        {step === 'channel' && (
          <>
            <p>Picnic wil even controleren dat jij het bent. Waar wil je de code ontvangen?</p>
            <button className="btn block" disabled={busy} onClick={() => send('SMS')}>Per sms</button>
            <button className="btn secondary block" disabled={busy} onClick={() => send('EMAIL')}>Per e-mail</button>
          </>
        )}
        {step === 'code' && (
          <form className="stack" style={{ gap: 14 }} onSubmit={verify}>
            <p>Vul de code in die je van Picnic kreeg.</p>
            <Field label="Code"><input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
            <button className="btn block" disabled={busy || !code.trim()}>{busy ? 'Even geduld…' : 'Bevestigen'}</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Sheet>
  )
}
