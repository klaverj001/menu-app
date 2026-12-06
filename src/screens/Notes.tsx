import { useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Member } from '../lib/types'
import { supabase } from '../lib/supabase'
import { fmtDayMonth, todayISO } from '../lib/dates'

export default function Notes({ data, me, onChange }: { data: HouseholdData; me: Member; onChange: () => void }) {
  const [text, setText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const names = new Map(data.members.map((m) => [m.user_id, m.display_name]))

  async function add(kind: 'note' | 'away') {
    setBusy(true); setError(null)
    const row: { household_id: string; kind: 'note' | 'away'; body: string; from_date?: string; to_date?: string } = kind === 'note'
      ? { household_id: data.household.id, kind, body: text.trim() }
      : { household_id: data.household.id, kind, from_date: from, to_date: to || from, body: text.trim() || 'Not home' }
    const { error } = await supabase.from('notes').insert(row)
    setBusy(false)
    if (error) { setError(error.message); return }
    setText(''); setFrom(''); setTo('')
    onChange()
  }

  async function withdraw(id: string) {
    await supabase.from('notes').delete().eq('id', id)
    onChange()
  }

  return (
    <>
      <header className="topbar"><h1>Notes</h1></header>
      <section className="card">
        <h2>Tell Claude</h2>
        <p className="small muted">Anything about meals or groceries: "no fish this week", "Laura's parents eat with us Saturday", "more spicy food". Claude picks it up within the hour.</p>
        <textarea value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Write a note…" />
        <div className="row">
          <button className="btn" disabled={busy || !text.trim()} onClick={() => add('note')}>Send note</button>
        </div>
        <hr />
        <h3>Away for a few days?</h3>
        <div className="row">
          <label style={{ flex: 1 }}>From<input type="date" min={todayISO()} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label style={{ flex: 1 }}>To<input type="date" min={from || todayISO()} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <button className="btn secondary" disabled={busy || !from} onClick={() => add('away')}>We're away</button>
        {error && <p className="error">{error}</p>}
      </section>
      <section className="stack">
        {data.notes.length === 0 && <p className="muted">No notes yet.</p>}
        {data.notes.map((n) => (
          <article key={n.id} className={`card note ${n.status}`}>
            <div className="spread small muted">
              <span>{names.get(n.author) ?? 'Someone'} · {new Date(n.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
              <span className={`badge ${n.status === 'open' ? 'accent' : ''}`}>{n.status === 'open' ? 'Waiting for Claude' : 'Done'}</span>
            </div>
            {n.kind === 'away' && n.from_date && (
              <p><b>Away</b> {fmtDayMonth(n.from_date)}{n.to_date && n.to_date !== n.from_date ? ` – ${fmtDayMonth(n.to_date)}` : ''}</p>
            )}
            {n.body && <p>{n.body}</p>}
            {n.reply && <p className="reply">Claude: {n.reply}</p>}
            {n.status === 'open' && n.author === me.user_id && (
              <button className="btn ghost small" style={{ justifySelf: 'start' }} onClick={() => withdraw(n.id)}>Withdraw</button>
            )}
          </article>
        ))}
      </section>
    </>
  )
}
