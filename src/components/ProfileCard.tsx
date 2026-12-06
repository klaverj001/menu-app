import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { summary, type Answers, type PlannerQuestion } from '../lib/profile'
import { ChevronIcon } from './Icons'

type Row = { answers: Answers; profile_md: string; updated_at: string; reviewed_at: string | null; questions: PlannerQuestion[] }

/** Household tab: the profile at a glance, the planner's questions, and what it understood. */
export default function ProfileCard({ householdId }: { householdId: string }) {
  const [row, setRow] = useState<Row | null>(null)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('answers, profile_md, updated_at, reviewed_at, questions').eq('household_id', householdId).maybeSingle()
      .then(({ data }) => { if (data) setRow(data as Row) })
  }, [householdId])

  if (!row) return null
  const a = row.answers ?? ({ people: [] } as Answers)
  const filled = (a.people?.length ?? 0) > 0
  const waiting = !!a.completed_at && (!row.reviewed_at || row.updated_at > row.reviewed_at)
  const open = (row.questions ?? []).map((q, i) => ({ ...q, i })).filter((q) => !q.a)

  async function setDietMode(on: boolean) {
    setError(null)
    const now = new Date().toISOString()
    const next = { ...row!.answers, diet_mode: on }
    const { error } = await supabase.from('profiles').update({ answers: next, updated_at: now }).eq('household_id', householdId)
    if (error) { setError(friendly(error)); return }
    setRow({ ...row!, answers: next, updated_at: now })
  }

  async function sendAnswers() {
    setError(null)
    const questions = row!.questions.map((q, i) => (answers[i]?.trim() ? { ...q, a: answers[i].trim() } : q))
    const now = new Date().toISOString()
    const { error } = await supabase.from('profiles').update({ questions, updated_at: now }).eq('household_id', householdId)
    if (error) { setError(friendly(error)); return }
    setRow({ ...row!, questions, updated_at: now }); setAnswers({}); setSaved(true)
  }

  return (
    <section className="card flush">
      <div className="list-head"><h3>Ons profiel</h3></div>
      <a className="list-row" href="#/profile">
        <span className="grow">
          {filled ? <>Profiel aanpassen<br /><span className="small muted">{summary(a)}</span></> : <>Profiel invullen<br /><span className="small muted">Duurt 2 minuten, daarna komt jullie eerste menu.</span></>}
        </span>
        <span className="chev"><ChevronIcon /></span>
      </a>
      {filled && (
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span className="grow">Dieetmodus<br /><span className="small muted">Meer eiwit, minder koolhydraten, lichtere porties</span></span>
          <input type="checkbox" className="switch" role="switch" checked={a.diet_mode ?? false} onChange={(e) => setDietMode(e.target.checked)} />
        </label>
      )}
      <div className="stack" style={{ padding: '8px 16px 16px', gap: 12 }}>
        {waiting && <p className="small muted">De planner leest je laatste wijzigingen, meestal binnen een paar minuten.</p>}
        {open.length > 0 && (
          <div className="ask">
            <h3>De planner vraagt</h3>
            {open.map((q) => (
              <label key={q.i} className="field"><span className="lbl">{q.q}</span>
                <input type="text" value={answers[q.i] ?? ''} onChange={(e) => { setAnswers({ ...answers, [q.i]: e.target.value }); setSaved(false) }} />
              </label>
            ))}
            <button className="btn" disabled={!Object.values(answers).some((v) => v.trim())} onClick={sendAnswers}>Antwoorden versturen</button>
          </div>
        )}
        {saved && <p className="ok">Dank je! De planner leest het meestal binnen een paar minuten.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {row.profile_md && (
          <details>
            <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600 }}>Wat de planner begreep</summary>
            <Markdown text={row.profile_md} />
          </details>
        )}
      </div>
    </section>
  )
}

/** Just enough markdown for the planner's summary: headings, bullets, bold, paragraphs. */
function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []
  let list: string[] = []
  const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))
  const flush = () => { if (list.length) { out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>); list = [] } }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (/^[-*] /.test(line)) { list.push(line.slice(2)); continue }
    flush()
    if (!line) continue
    if (line.startsWith('#')) out.push(<h4 key={out.length}>{line.replace(/^#+\s*/, '')}</h4>)
    else out.push(<p key={out.length}>{bold(line)}</p>)
  }
  flush()
  return <div className="understood">{out}</div>
}
