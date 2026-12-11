import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { summary, type Answers, type PlannerQuestion, type Progress } from '../lib/profile'
import { CheckIcon, ChevronIcon } from './Icons'

type Row = { answers: Answers; profile_md: string; updated_at: string; reviewed_at: string | null; questions: PlannerQuestion[] }

/** Household tab: the profile at a glance, the planner's questions, and what it understood. */
export default function ProfileCard({ householdId, userId, isOwner }: { householdId: string; userId: string; isOwner: boolean }) {
  const [row, setRow] = useState<Row | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [saved, setSaved] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('answers, profile_md, updated_at, reviewed_at, questions').eq('household_id', householdId).maybeSingle()
      .then(({ data }) => { if (data) setRow(data as Row) })
    supabase.rpc('profile_progress', { p_household: householdId }).then(({ data }) => setProgress(data as Progress | null))
  }, [householdId])

  // A "vragen voor jullie" notification opens #/household?ask=1: scroll to the questions once they are on screen.
  // (Also when the app was already open on this screen: the hash changes then.)
  const askRef = useRef<HTMLFormElement>(null)
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const hasOpen = !!row?.questions?.some((q) => !q.a)
  useEffect(() => {
    if (!hasOpen || !/[?&]ask=1/.test(hash)) return
    requestAnimationFrame(() => askRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    history.replaceState(null, '', hash.replace(/[?&]ask=1/, ''))   // once: a reload or later visit stays at the top
  }, [hasOpen, hash])
  if (!row || !progress) return null
  const a = row.answers ?? ({ people: [] } as Answers)
  const myDone = progress.people.some((p) => p.user_id === userId && p.done)
  const filled = myDone || (isOwner && progress.household_done)
  const waitingFor = progress.people.filter((p) => !p.done)
  const waiting = progress.ready && (!row.reviewed_at || row.updated_at > row.reviewed_at)
  // Everyone does their own part; the first menu waits for all of them, unless the owner goes ahead.
  const showWho = progress.people.length > 1 || waitingFor.length > 0
  const open = (row.questions ?? []).map((q, i) => ({ ...q, i })).filter((q) => !q.a)

  async function setDietMode(on: boolean) {
    setError(null)
    const now = new Date().toISOString()
    const next = { ...row!.answers, diet_mode: on }
    const { error } = await supabase.from('profiles').update({ answers: next, updated_at: now }).eq('household_id', householdId)
    if (error) { setError(friendly(error)); return }
    setRow({ ...row!, answers: next, updated_at: now })
  }

  async function startNow() {
    setError(null)
    const now = new Date().toISOString()
    const next = { ...row!.answers, start_now: now }
    const { error } = await supabase.from('profiles').update({ answers: next, updated_at: now }).eq('household_id', householdId)
    if (error) { setError(friendly(error)); return }
    setRow({ ...row!, answers: next, updated_at: now }); setProgress({ ...progress!, start_now: true, ready: true })
  }

  // A form, so the keyboard's Return/Ga also sends. It merges into the questions as they are on the server now (the
  // planner may have asked new ones meanwhile) and checks that the save really landed before saying thanks.
  async function sendAnswers(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    setError(null); setSending(true)
    try {
      const typed = new Map(row!.questions.map((q, i) => [q.q, answers[i]?.trim()]).filter(([, a]) => a) as [string, string][])
      const { data: cur, error: readError } = await supabase.from('profiles').select('questions').eq('household_id', householdId).single()
      if (readError) throw readError
      const questions = ((cur.questions ?? []) as PlannerQuestion[]).map((q) => (typed.has(q.q) ? { ...q, a: typed.get(q.q) } : q))
      const now = new Date().toISOString()
      const { data, error } = await supabase.from('profiles').update({ questions, updated_at: now }).eq('household_id', householdId).select('household_id')
      if (error) throw error
      if (!data?.length) throw new Error('not saved')
      setRow({ ...row!, questions, updated_at: now }); setAnswers({}); setSaved(true)
    } catch (err) {
      setError(friendly(err))
    } finally { setSending(false) }
  }

  return (
    <section className="card flush">
      <div className="list-head"><h3>Ons profiel</h3></div>
      <a className="list-row" href="#/profile">
        <span className="grow">
          {filled ? <>{isOwner ? 'Profiel aanpassen' : 'Mijn deel aanpassen'}<br /><span className="small muted">{summary(a)}</span></>
            : <>{isOwner ? 'Profiel invullen' : 'Vul je eigen deel in'}<br /><span className="small muted">Duurt een paar minuten: je doel, wat je niet eet en wat je lekker vindt.</span></>}
        </span>
        <span className="chev"><ChevronIcon /></span>
      </a>
      {filled && (
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span className="grow">Dieetmodus<br /><span className="small muted">Meer eiwit, minder koolhydraten, lichtere porties</span></span>
          <input type="checkbox" className="switch" role="switch" checked={a.diet_mode ?? false} onChange={(e) => setDietMode(e.target.checked)} />
        </label>
      )}
      {showWho && progress.people.map((p) => (
        <div key={p.name + (p.user_id ?? '')} className="list-row">
          <span className="grow">{p.name}{p.user_id === userId ? ' (jij)' : ''}<br />
            <span className="small muted">{p.done ? 'Eigen deel ingevuld' : p.invited ? 'Uitgenodigd, nog niet ingelogd' : 'Nog niet ingevuld'}</span></span>
          {p.done && <CheckIcon />}
        </div>
      ))}
      <div className="stack" style={{ padding: '8px 16px 16px', gap: 12 }}>
        {!row.reviewed_at && progress.household_done && !progress.ready && (
          <p className="small muted">Het eerste menu komt zodra {waitingFor.map((p) => p.name).join(' en ')} {waitingFor.length > 1 ? 'hun' : 'het'} eigen deel {waitingFor.length > 1 ? 'hebben' : 'heeft'} ingevuld.</p>
        )}
        {isOwner && !row.reviewed_at && progress.household_done && !progress.ready && (
          <button className="btn secondary" onClick={startNow}>Niet wachten, maak het menu nu</button>
        )}
        {waiting && <p className="small muted">Ontvangen. De planner leest je laatste wijzigingen en past het menu aan, meestal binnen 15 minuten. Je krijgt een melding als het klaar is.</p>}
        {open.length > 0 && (
          <form className="ask" ref={askRef} onSubmit={sendAnswers} style={{ scrollMarginTop: 16 }}>
            <h3>De planner vraagt</h3>
            {open.map((q) => (
              <label key={q.i} className="field"><span className="lbl">{q.q}</span>
                <input type="text" enterKeyHint="send" value={answers[q.i] ?? ''} onChange={(e) => { setAnswers({ ...answers, [q.i]: e.target.value }); setSaved(false) }} />
              </label>
            ))}
            <button type="submit" className="btn" disabled={sending || !Object.values(answers).some((v) => v.trim())}>{sending ? 'Versturen…' : 'Antwoorden versturen'}</button>
          </form>
        )}
        {saved && <p className="ok">Dank je, je antwoorden zijn binnen! De planner past het menu erop aan, meestal binnen 15 minuten. Je krijgt een melding als het klaar is.</p>}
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
