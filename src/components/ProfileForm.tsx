import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Person = { name: string; age?: number; height_cm?: number; weight_kg?: number; activity?: string; goal?: string; goal_kg?: number }

export type Answers = {
  people: Person[]
  cook_minutes?: number
  appliances?: string[]
  cutting?: string
  likes?: string
  dislikes?: string
  allergies?: string
  breakfast?: string
  lunch?: string
  diet?: string
  budget_week?: number
  extra?: string
}

const APPLIANCES = ['Oven', 'Microwave', 'Frying pan', 'Pot / hob', 'Air fryer', 'Slow cooker']
const ACTIVITY = ['Mostly sitting', 'On my feet', 'Sport 1–2× a week', 'Sport 3–5× a week', 'Very active']
const GOALS = ['Stay the same', 'Lose weight', 'Gain muscle', 'Eat healthier']

/** The questionnaire Claude plans from. Saved answers are turned into the household profile by the planner. */
export default function ProfileForm({ householdId }: { householdId: string }) {
  const [a, setA] = useState<Answers | null>(null)
  const [profileMd, setProfileMd] = useState('')
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('answers, profile_md').eq('household_id', householdId).maybeSingle().then(({ data }) => {
      const answers = (data?.answers ?? {}) as Partial<Answers>
      setA({ people: [], appliances: ['Oven', 'Microwave'], ...answers } as Answers)
      setProfileMd(data?.profile_md ?? '')
      if (!answers.people?.length) setOpen(true)
    })
  }, [householdId])

  if (!a) return null
  const set = (patch: Partial<Answers>) => { setA({ ...a, ...patch }); setSaved(null) }
  const setPerson = (i: number, patch: Partial<Person>) => set({ people: a.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const num = (v: string) => (v === '' ? undefined : Number(v))

  async function save() {
    setError(null)
    const { data: u } = await supabase.auth.getUser()
    const { error } = await supabase.from('profiles').update({ answers: a, updated_at: new Date().toISOString(), updated_by: u.user?.id }).eq('household_id', householdId)
    if (error) setError(error.message)
    else setSaved('Saved. Claude uses this for your next menu.')
  }

  return (
    <section className="card">
      <div className="spread">
        <h2>Our profile</h2>
        <button className="btn ghost small" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</button>
      </div>
      {!open && (
        <p className="small muted">
          {a.people.length ? `${a.people.map((p) => p.name).join(', ')}. ` : 'Not filled in yet. '}
          {a.diet ? `Goal: ${a.diet}. ` : ''}Claude plans your menu from this.
        </p>
      )}
      {open && (
        <div className="stack" style={{ gap: 14 }}>
          <h3>Who eats</h3>
          {a.people.map((p, i) => (
            <div key={i} className="card" style={{ padding: 12 }}>
              <div className="row">
                <input type="text" placeholder="Name" value={p.name} onChange={(e) => setPerson(i, { name: e.target.value })} style={{ flex: 2 }} />
                <button className="btn ghost small" onClick={() => set({ people: a.people.filter((_, j) => j !== i) })}>Remove</button>
              </div>
              <div className="row">
                <label style={{ flex: 1 }}>Age<input type="number" value={p.age ?? ''} onChange={(e) => setPerson(i, { age: num(e.target.value) })} /></label>
                <label style={{ flex: 1 }}>Height cm<input type="number" value={p.height_cm ?? ''} onChange={(e) => setPerson(i, { height_cm: num(e.target.value) })} /></label>
                <label style={{ flex: 1 }}>Weight kg<input type="number" value={p.weight_kg ?? ''} onChange={(e) => setPerson(i, { weight_kg: num(e.target.value) })} /></label>
              </div>
              <label>Activity
                <select value={p.activity ?? ''} onChange={(e) => setPerson(i, { activity: e.target.value })}>
                  <option value="">–</option>{ACTIVITY.map((x) => <option key={x}>{x}</option>)}
                </select>
              </label>
              <div className="row">
                <label style={{ flex: 2 }}>Goal
                  <select value={p.goal ?? ''} onChange={(e) => setPerson(i, { goal: e.target.value })}>
                    <option value="">–</option>{GOALS.map((x) => <option key={x}>{x}</option>)}
                  </select>
                </label>
                {p.goal === 'Lose weight' && <label style={{ flex: 1 }}>How many kg<input type="number" value={p.goal_kg ?? ''} onChange={(e) => setPerson(i, { goal_kg: num(e.target.value) })} /></label>}
              </div>
            </div>
          ))}
          <button className="btn secondary small" style={{ justifySelf: 'start' }} onClick={() => set({ people: [...a.people, { name: '' }] })}>+ Add person</button>

          <h3>Cooking</h3>
          <label>Most minutes you want to spend on dinner<input type="number" value={a.cook_minutes ?? ''} onChange={(e) => set({ cook_minutes: num(e.target.value) })} /></label>
          <div className="stack"><span className="small muted">What you have</span>
            <div className="chips">
              {APPLIANCES.map((x) => {
                const on = a.appliances?.includes(x)
                return <button key={x} type="button" className={`chip ${on ? 'on' : ''}`}
                  onClick={() => set({ appliances: on ? a.appliances!.filter((y) => y !== x) : [...(a.appliances ?? []), x] })}>{x}</button>
              })}
            </div>
          </div>
          <label>Chopping and prep<select value={a.cutting ?? ''} onChange={(e) => set({ cutting: e.target.value })}>
            <option value="">–</option><option>As little as possible</option><option>Some is fine</option><option>We like cooking</option>
          </select></label>

          <h3>Food</h3>
          <label>Loves (dishes, cuisines)<textarea value={a.likes ?? ''} onChange={(e) => set({ likes: e.target.value })} /></label>
          <label>Doesn't like<textarea value={a.dislikes ?? ''} onChange={(e) => set({ dislikes: e.target.value })} /></label>
          <label>Allergies or can't eat<input type="text" value={a.allergies ?? ''} onChange={(e) => set({ allergies: e.target.value })} /></label>
          <label>Breakfast<input type="text" value={a.breakfast ?? ''} onChange={(e) => set({ breakfast: e.target.value })} placeholder="e.g. quark with granola, no bread" /></label>
          <label>Lunch<input type="text" value={a.lunch ?? ''} onChange={(e) => set({ lunch: e.target.value })} placeholder="e.g. at work, grab & go salads" /></label>
          <label>Diet or health goal<input type="text" value={a.diet ?? ''} onChange={(e) => set({ diet: e.target.value })} placeholder="e.g. more protein, fewer carbs" /></label>
          <label>Grocery budget per week (€)<input type="number" value={a.budget_week ?? ''} onChange={(e) => set({ budget_week: num(e.target.value) })} /></label>
          <label>Anything else<textarea value={a.extra ?? ''} onChange={(e) => set({ extra: e.target.value })} /></label>

          <button className="btn" onClick={save}>Save profile</button>
          {saved && <p className="ok">{saved}</p>}
          {error && <p className="error">{error}</p>}
          {profileMd && (
            <details>
              <summary className="small muted">What Claude knows about you</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem' }}>{profileMd}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
