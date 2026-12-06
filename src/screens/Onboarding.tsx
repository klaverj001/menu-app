import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Member } from '../lib/types'

/** First login: start a household or join one with an invite code. */
export default function Onboarding({ onDone }: { onDone: (m: Member) => void }) {
  const invite = new URLSearchParams(location.hash.split('?')[1] ?? '').get('invite') ?? ''
  const [mode, setMode] = useState<'new' | 'join'>(invite ? 'join' : 'new')
  const [name, setName] = useState('')
  const [household, setHousehold] = useState('')
  const [code, setCode] = useState(invite)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const res = mode === 'new'
      ? await supabase.rpc('create_household', { p_name: household.trim(), p_display_name: name.trim() })
      : await supabase.rpc('join_household', { p_code: code.trim().toLowerCase(), p_display_name: name.trim() })
    if (res.error) {
      setBusy(false)
      setError(mode === 'join' ? 'That invite code is not valid (or already used). Ask for a new one.' : res.error.message)
      return
    }
    const { data } = await supabase.from('household_members').select('*').eq('household_id', res.data as string)
    const { data: user } = await supabase.auth.getUser()
    location.hash = mode === 'new' ? '#/household' : '#/menu'
    onDone(((data ?? []) as Member[]).find((m) => m.user_id === user.user?.id)!)
  }

  return (
    <main className="app">
      <h1>Welcome</h1>
      <div className="row">
        <button className={`chip ${mode === 'new' ? 'on' : ''}`} onClick={() => setMode('new')}>Start a household</button>
        <button className={`chip ${mode === 'join' ? 'on' : ''}`} onClick={() => setMode('join')}>I have an invite code</button>
      </div>
      <form className="card" onSubmit={submit}>
        <label><span className="lbl">Your name</span>
          <input type="text" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" />
        </label>
        {mode === 'new' ? (
          <label><span className="lbl">Household name</span>
            <input type="text" required maxLength={80} value={household} onChange={(e) => setHousehold(e.target.value)} placeholder="e.g. Home" />
          </label>
        ) : (
          <label><span className="lbl">Invite code</span>
            <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="12 letters and digits" />
          </label>
        )}
        <button className="btn" disabled={busy}>{mode === 'new' ? 'Create household' : 'Join household'}</button>
        {error && <p className="error">{error}</p>}
      </form>
      {mode === 'new' && <p className="muted small">Next you fill in a short profile: who eats, what you like, how much you want to cook. Claude makes your first menu from that.</p>}
    </main>
  )
}
