import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import type { Answers } from '../lib/profile'
import { Sheet } from './ui'

/** Small "Dieetmodus" pill on the menu, on or off; tap it to switch. */
export default function DietPill({ householdId, onToast }: { householdId: string; onToast: (text: string) => void }) {
  const [answers, setAnswers] = useState<Answers | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    supabase.from('profiles').select('answers').eq('household_id', householdId).maybeSingle()
      .then(({ data }) => { if (data) setAnswers(data.answers as Answers) })
  }, [householdId])

  if (!answers) return null

  async function set(on: boolean) {
    const next = { ...answers!, diet_mode: on }
    const { error } = await supabase.from('profiles').update({ answers: next, updated_at: new Date().toISOString() }).eq('household_id', householdId)
    if (error) { onToast(friendly(error)); return }
    setAnswers(next); setOpen(false)
    onToast(on ? 'Dieetmodus staat weer aan' : 'Dieetmodus staat uit')
  }

  return (
    <>
      <button className={`pill diet ${answers.diet_mode ? '' : 'off'}`} onClick={() => setOpen(true)}>{answers.diet_mode ? 'Dieetmodus aan' : 'Dieetmodus uit'}</button>
      {open && (
        <Sheet label="Dieetmodus" onClose={() => setOpen(false)}>
          <div className="body top stack" style={{ gap: 12 }}>
          <h2>Dieetmodus</h2>
          <p>Meer eiwit en groente, minder koolhydraten en wat lichtere porties.</p>
          <p className="small muted">De planner past de volgende boodschappen aan, meestal binnen een paar minuten.</p>
          {answers?.diet_mode
            ? <button className="btn ghost" onClick={() => set(false)}>Dieetmodus uitzetten</button>
            : <button className="btn" onClick={() => set(true)}>Dieetmodus aanzetten</button>}
          </div>
        </Sheet>
      )}
    </>
  )
}
