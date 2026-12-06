import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { summary, type Answers, type PlannerQuestion } from '../lib/profile'

type Row = { answers: Answers; profile_md: string; updated_at: string; reviewed_at: string | null; questions: PlannerQuestion[] }

/** Home tab: the profile at a glance, what the planner understood, and its questions. */
export default function ProfileCard({ householdId }: { householdId: string }) {
  const [row, setRow] = useState<Row | null>(null)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    supabase.from('profiles').select('answers, profile_md, updated_at, reviewed_at, questions').eq('household_id', householdId).maybeSingle()
      .then(({ data }) => { if (data) setRow(data as Row) })
  }, [householdId])

  if (!row) return null
  const a = row.answers ?? ({ people: [] } as Answers)
  const filled = (a.people?.length ?? 0) > 0
  const waiting = !!a.completed_at && (!row.reviewed_at || row.updated_at > row.reviewed_at)
  const open = (row.questions ?? []).map((q, i) => ({ ...q, i })).filter((q) => !q.a)

  async function sendAnswers() {
    const questions = row!.questions.map((q, i) => (answers[i]?.trim() ? { ...q, a: answers[i].trim() } : q))
    const now = new Date().toISOString()
    const { error } = await supabase.from('profiles').update({ questions, updated_at: now }).eq('household_id', householdId)
    if (!error) { setRow({ ...row!, questions, updated_at: now }); setAnswers({}); setSaved(true) }
  }

  return (
    <section className="card stack">
      <div className="spread">
        <h2>Our profile</h2>
        <a className="btn ghost small" href="#/profile">{filled ? 'Edit' : 'Set up'}</a>
      </div>
      {filled
        ? <p className="small muted">{summary(a)}</p>
        : <p className="small">Not set up yet. It takes about 2 minutes, and your first menu is made from it.</p>}
      {!filled && <a className="btn" href="#/profile">Set up our profile</a>}
      {waiting && <p className="hint">The planner reads your latest changes within the hour.</p>}

      {open.length > 0 && (
        <div className="stack">
          <h3>The planner asks</h3>
          {open.map((q) => (
            <label key={q.i}>{q.q}
              <input type="text" value={answers[q.i] ?? ''} onChange={(e) => { setAnswers({ ...answers, [q.i]: e.target.value }); setSaved(false) }} />
            </label>
          ))}
          <button className="btn secondary" disabled={!Object.values(answers).some((v) => v.trim())} onClick={sendAnswers}>Send answers</button>
        </div>
      )}
      {saved && <p className="ok">Thanks, the planner picks this up within the hour.</p>}

      {row.profile_md && (
        <details>
          <summary className="small muted">What the planner understood</summary>
          <pre className="profile-md">{row.profile_md}</pre>
        </details>
      )}
    </section>
  )
}
