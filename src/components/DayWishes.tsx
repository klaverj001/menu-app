// A day's wishes ("Avondeten: biefstuk"), typed in the change sheet of a meal. Shown on that day of the menu:
// waiting while the planner works on it (it can be withdrawn), then the planner's reply.
import type { Note } from '../lib/types'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { ToastMsg } from './ui'

export default function DayWishes({ day, notes, toast }: { day: string; notes: Note[]; toast: (t: ToastMsg) => void }) {
  // Older week wishes span several days: show them on their first day.
  const wishes = notes.filter((n) => n.kind === 'wish' && n.from_date === day)
  if (!wishes.length) return null

  async function withdraw(id: string) {
    const { data, error } = await supabase.from('notes').delete().eq('id', id).select('id')
    if (error) { toast({ text: friendly(error) }); return }
    if (!data?.length) toast({ text: 'Alleen wie de wens schreef, kan hem intrekken.' })
  }

  return (
    <div className="day-wishes">
      {wishes.map((w) => (
        <div key={w.id} className={`wish ${w.status}`}>
          <span className="grow">
            <b>Wens · {w.body}</b><br />
            <span className="small muted">{w.status === 'open' ? 'De planner zet het in het menu, meestal binnen een paar minuten.' : w.reply}</span>
          </span>
          {w.status === 'open' && <button className="btn ghost small" onClick={() => withdraw(w.id)}>Intrekken</button>}
        </div>
      ))}
    </div>
  )
}
