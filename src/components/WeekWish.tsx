// Week wishes: "this week I'd like steak". Under each week of the menu: the wishes for that week and a button to
// add one. A wish is a 'wish' note for that week's days whose groceries can still change; the watcher on Jimmy's
// PC puts the dish on one of those days and redoes the shopping (the planner's reply shows here when done).
import { useState } from 'react'
import type { Note, PlanDay } from '../lib/types'
import { fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { Field, Sheet, type ToastMsg } from './ui'

type Props = { householdId: string; days: PlanDay[]; notes: Note[]; today: string
  ordered: (day: string) => boolean; toast: (t: ToastMsg) => void }

export default function WeekWish({ householdId, days, notes, today, ordered, toast }: Props) {
  const [asking, setAsking] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const first = days[0].day
  const last = days[days.length - 1].day
  // Days a wish can still land on: from tomorrow, at home, groceries not ordered yet.
  const open = days.filter((d) => d.day > today && !d.away && !ordered(d.day))
  const wishes = notes.filter((n) => n.kind === 'wish' && n.from_date && n.from_date <= last && (n.to_date ?? n.from_date) >= first)

  async function send() {
    const body = text.trim()
    if (!body) return
    setBusy(true)
    const { error } = await supabase.from('notes').insert({ household_id: householdId, kind: 'wish',
      from_date: open[0].day, to_date: open[open.length - 1].day, body })
    setBusy(false)
    if (error) { toast({ text: friendly(error) }); return }
    setAsking(false); setText('')
    toast({ text: 'Wens doorgegeven aan de planner' })
  }
  async function withdraw(id: string) {
    const { data, error } = await supabase.from('notes').delete().eq('id', id).select('id')
    if (error) { toast({ text: friendly(error) }); return }
    if (!data?.length) toast({ text: 'Alleen wie de wens schreef, kan hem intrekken.' })
  }

  if (!wishes.length && !open.length) return null
  return (
    <>
      <div className="week-wishes">
        {wishes.map((w) => (
          <div key={w.id} className={`wish ${w.status}`}>
            <span className="grow">
              <b>Wens: {w.body}</b><br />
              <span className="small muted">{w.status === 'open' ? 'De planner zet het in het menu, meestal binnen een paar minuten.' : w.reply}</span>
            </span>
            {w.status === 'open' && <button className="btn ghost small" onClick={() => withdraw(w.id)}>Intrekken</button>}
          </div>
        ))}
        {open.length > 0 && (
          <button className="btn ghost small wish-add" onClick={() => setAsking(true)}>+ Wens voor deze week</button>
        )}
      </div>
      {asking && (
        <Sheet label="Wens voor deze week" onClose={() => setAsking(false)}>
          <div className="body top stack" style={{ gap: 12 }}>
            <h2>Wat wil je deze week eten?</h2>
            <p className="muted">De planner zet het op een dag tussen {fmtShort(open[0].day)} en {fmtShort(open[open.length - 1].day)} en past de boodschappen aan.
              Dagen waarvan de boodschappen al besteld zijn, blijven hetzelfde.</p>
            <Field label="Je wens">
              <textarea maxLength={300} value={text} onChange={(e) => setText(e.target.value)} autoFocus
                placeholder="Bijv. een keer biefstuk, lasagne op zaterdag, sushi voor Laura" />
            </Field>
            <button className="btn block" disabled={busy || !text.trim()} onClick={send}>{busy ? 'Even geduld…' : 'Geef door'}</button>
            <button className="btn ghost block" onClick={() => setAsking(false)}>Toch niet</button>
          </div>
        </Sheet>
      )}
    </>
  )
}
