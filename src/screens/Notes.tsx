import { useCallback, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Member, Note } from '../lib/types'
import { supabase } from '../lib/supabase'
import { fmtDayMonth, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { Field, Toast, type ToastMsg } from '../components/ui'

const when = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })

/** "Wensen": tell the planner anything about meals or groceries, and see what it answered. */
export default function Notes({ data, me, onChange }: { data: HouseholdData; me: Member; onChange: () => void }) {
  const [text, setText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [awayOpen, setAwayOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const names = new Map(data.members.map((m) => [m.user_id, m.display_name]))

  async function add(kind: 'note' | 'away') {
    setBusy(true); setError(null)
    const row: { household_id: string; kind: 'note' | 'away'; body: string; from_date?: string; to_date?: string } = kind === 'note'
      ? { household_id: data.household.id, kind, body: text.trim() }
      : { household_id: data.household.id, kind, from_date: from, to_date: to || from, body: text.trim() || 'Niet thuis' }
    const { error } = await supabase.from('notes').insert(row)
    setBusy(false)
    if (error) { setError(friendly(error)); return }
    setText(''); setFrom(''); setTo(''); setAwayOpen(false)
    setToast({ text: 'Verstuurd! De planner leest het binnen een uur.' })
    onChange()
  }

  async function withdraw(n: Note) {
    const { error } = await supabase.from('notes').delete().eq('id', n.id)
    if (error) { setToast({ text: friendly(error) }); return }
    onChange()
    setToast({
      text: 'Ingetrokken',
      undo: async () => {
        await supabase.from('notes').insert({ household_id: n.household_id, kind: n.kind, from_date: n.from_date, to_date: n.to_date, body: n.body })
        onChange()
      },
    })
  }

  return (
    <>
      <header className="topbar"><h1>Wensen</h1></header>
      <section className="card">
        <h3>Laat het de planner weten</h3>
        <p className="small muted">Bijvoorbeeld “deze week geen vis” of “zaterdag eten er 2 extra mee”. De planner leest het binnen een uur.</p>
        <textarea value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Schrijf je wens…" aria-label="Je wens" />
        <button className="btn" style={{ justifySelf: 'end' }} disabled={busy || !text.trim()} onClick={() => add('note')}>Versturen</button>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <section className="card">
        <button className="spread" style={{ border: 0, background: 'none', padding: 0, minHeight: 44, cursor: 'pointer' }} onClick={() => setAwayOpen(!awayOpen)} aria-expanded={awayOpen}>
          <h3>Een paar dagen weg?</h3><span className="muted">{awayOpen ? '−' : '+'}</span>
        </button>
        {awayOpen && (
          <>
            <div className="halves">
              <Field label="Van"><input type="date" min={todayISO()} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="Tot en met"><input type="date" min={from || todayISO()} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            </div>
            <button className="btn secondary" disabled={busy || !from} onClick={() => add('away')}>We zijn weg</button>
          </>
        )}
      </section>

      <section className="bubbles">
        {data.notes.length === 0 && (
          <div className="empty"><p className="muted">Nog geen wensen. Schrijf hierboven wat je wilt.</p></div>
        )}
        {data.notes.map((n) => {
          const mine = n.author === me.user_id
          return (
            <div key={n.id} className="stack">
              <div className={`bubble-row ${mine ? 'mine' : ''}`}>
                <span className="caption" style={{ textTransform: 'none' }}>{mine ? 'Jij' : names.get(n.author) ?? 'Iemand'} · {when(n.created_at)}</span>
                <div className="bubble">
                  {n.kind === 'away' && n.from_date && (
                    <b>Weg: {fmtDayMonth(n.from_date)}{n.to_date && n.to_date !== n.from_date ? ` – ${fmtDayMonth(n.to_date)}` : ''}</b>
                  )}
                  {n.kind === 'swap' ? <span>Gewisseld: {n.body.replace(/^Swapped \w+: /, '').replace(' -> ', ' → ')}</span> : n.body && <span>{n.body}</span>}
                  <span className="row">
                    <span className={`pill ${n.status === 'open' ? 'order' : ''}`}>{n.status === 'open' ? 'Planner kijkt ernaar' : 'Geregeld'}</span>
                    {n.status === 'open' && mine && n.kind !== 'swap' && <button className="btn ghost small" onClick={() => withdraw(n)}>Intrekken</button>}
                  </span>
                </div>
              </div>
              {n.reply && (
                <div className="planner-row">
                  <span className="avatar"><img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" /></span>
                  <div className="bubble planner"><span className="caption" style={{ textTransform: 'none' }}>De planner</span><span>{n.reply}</span></div>
                </div>
              )}
            </div>
          )
        })}
      </section>
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}
