// "Ander menu": not happy with the menu? Ask the planner for a new one, 3 times per menu. It covers the days from
// tomorrow whose groceries aren't ordered yet; the watcher on Jimmy's PC makes it within minutes. While it works,
// a banner says so (the open 'redo' note, live through realtime on notes).
import { useEffect, useState } from 'react'
import type { Note, Plan } from '../lib/types'
import { fmtLong, fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { Field, Sheet, type ToastMsg } from './ui'

type State = { from: string | null; to: string; used: number; left: number; busy: boolean }
const ERRORS = {
  new_menu_busy: 'De planner maakt al een nieuw menu.',
  new_menu_limit: 'Je hebt al 3 keer een ander menu gevraagd voor deze periode.',
  new_menu_nothing: 'Er zijn geen dagen meer om te veranderen: de boodschappen zijn al besteld.',
}

/** The banner while the planner works (top of the menu). */
export function NewMenuBanner({ notes }: { notes: Note[] }) {
  const working = notes.find((n) => n.kind === 'redo' && n.status === 'open')
  if (!working) return null
  return (
    <div className="banner">
      <span className="headline">Er komt een ander menu</span>
      <p>De planner maakt een nieuw menu vanaf {fmtShort(working.from_date!)}, meestal binnen een paar minuten. Je krijgt een melding als het klaar is.</p>
    </div>
  )
}

/** The ask (end of the menu); hidden while a new menu is being made. */
export default function NewMenu({ plan, notes, toast }: { plan: Plan; notes: Note[]; toast: (t: ToastMsg) => void }) {
  const [state, setState] = useState<State | null>(null)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const working = notes.find((n) => n.kind === 'redo' && n.status === 'open')
  // Reload the count when the redo notes change (asked here, on another phone, or answered by the planner).
  const redoKey = notes.filter((n) => n.kind === 'redo').map((n) => n.id + n.status).join()

  useEffect(() => {
    supabase.rpc('new_menu_state', { p_plan: plan.id }).then(({ data, error }) => { if (!error) setState(data as State) })
  }, [plan.id, redoKey])

  async function ask() {
    setBusy(true)
    const { error } = await supabase.rpc('request_new_menu', { p_plan: plan.id, p_reason: reason })
    setBusy(false)
    if (error) { toast({ text: friendly(error, ERRORS) }); return }
    setAsking(false); setReason('')
    toast({ text: 'De planner maakt een ander menu' })
  }

  if (working) return null
  if (!state?.from) return null

  return (
    <>
      <div className="card new-menu">
        <p className="muted">Niet blij met dit menu?</p>
        {state.left > 0
          ? <button className="btn secondary" onClick={() => setAsking(true)}>Ander menu</button>
          : <p className="small muted">Je hebt al 3 keer een ander menu gevraagd. Wissel losse gerechten met het wisselicoon.</p>}
        {state.left > 0 && <p className="small muted">Nog {state.left} keer voor deze periode</p>}
      </div>
      {asking && (
        <Sheet label="Ander menu" onClose={() => setAsking(false)}>
          <div className="body top stack" style={{ gap: 12 }}>
            <h2>Een ander menu vanaf {fmtLong(state.from)}?</h2>
            <p className="muted">De planner maakt nieuwe gerechten voor {fmtShort(state.from)} t/m {fmtShort(state.to)} en past de boodschappen aan.
              Dagen waarvan de boodschappen al besteld zijn, blijven hetzelfde.</p>
            <Field label="Wat vond je er niet goed aan? (mag leeg)">
              <textarea maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Bijv. te veel kip, meer pasta, sneller klaar" />
            </Field>
            <button className="btn block" disabled={busy} onClick={ask}>{busy ? 'Even geduld…' : 'Maak een ander menu'}</button>
            <button className="btn ghost block" onClick={() => setAsking(false)}>Toch niet</button>
            <p className="small muted" style={{ textAlign: 'center' }}>Dit kan {state.left} keer per periode.</p>
          </div>
        </Sheet>
      )}
    </>
  )
}
