import { useEffect, useState } from 'react'
import { photoUrl, supabase } from '../lib/supabase'
import {
  ACTIVITY, APPLIANCES, AVOID, BREAKFAST, COOK_MINUTES, CUTTING, DAYS, DIET, DINNER, GOALS, LUNCH, WINDOWS,
  type Answers, type Person, type Taste,
} from '../lib/profile'

type Props = {
  householdId: string
  myName: string
  myEmail: string
  isOwner: boolean
  onClose: () => void
}
type TastePhoto = { slug: string; title: string; photo_path: string }
type Invited = { name: string; email: string }

const STEPS = ['Who eats', 'Goals', 'Cooking', 'Meals', 'Tastes', 'Avoid & diet', 'Groceries', 'Check']

/** Step-by-step profile setup. Saves as you go; the planner on Jimmy's PC reads it when you finish. */
export default function ProfileWizard({ householdId, myName, myEmail, isOwner, onClose }: Props) {
  const [a, setA] = useState<Answers | null>(null)
  const [step, setStep] = useState(0)
  const [photos, setPhotos] = useState<TastePhoto[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Invited[] | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('answers').eq('household_id', householdId).maybeSingle().then(({ data }) => {
      const saved = (data?.answers ?? {}) as Partial<Answers>
      let people = saved.people ?? []
      // make sure "me" is in the list, first
      if (!people.some((p) => p.me || p.name === myName)) people = [{ name: myName, me: true }, ...people]
      else people = people.map((p) => (p.name === myName ? { ...p, me: true } : p))
      setA({ appliances: ['Oven', 'Microwave'], ...saved, people })
    })
    supabase.from('recipes').select('slug, title, photo_path').not('photo_path', 'is', null).limit(60).then(({ data }) => {
      const seen = new Set<string>()
      setPhotos(((data ?? []) as TastePhoto[]).filter((r) => !seen.has(r.slug) && seen.add(r.slug)).slice(0, 24))
    })
  }, [householdId, myName])

  if (!a) return <div className="app center"><p className="muted">Loading…</p></div>

  const set = (patch: Partial<Answers>) => setA({ ...a, ...patch })
  const setPerson = (i: number, patch: Partial<Person>) => set({ people: a.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const toggle = (key: keyof Answers, value: string) => {
    const list = (a[key] as string[] | undefined) ?? []
    set({ [key]: list.includes(value) ? list.filter((x) => x !== value) : [...list, value] } as Partial<Answers>)
  }
  const num = (v: string) => (v === '' ? undefined : Number(v))

  async function save(final: boolean) {
    const answers = final ? { ...a!, completed_at: new Date().toISOString() } : a!
    const { data: u } = await supabase.auth.getUser()
    const row: Record<string, unknown> = { answers, updated_by: u.user?.id }
    if (final) row.updated_at = new Date().toISOString()
    const { error } = await supabase.from('profiles').update(row).eq('household_id', householdId)
    if (error) throw new Error(error.message)
  }

  async function next() {
    setError(null)
    if (step === 0 && a!.people.some((p) => !p.name.trim())) { setError('Give everyone a name.'); return }
    if (step === 0 && a!.people.some((p) => p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email.trim()))) { setError('One of the emails does not look right.'); return }
    setBusy(true)
    try {
      if (step < STEPS.length - 1) { await save(false); setStep(step + 1); window.scrollTo(0, 0) }
      else await finish()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }

  async function finish() {
    await save(true)
    if (isOwner && a!.delivery_days?.length) {
      await supabase.from('households').update({ deliveries: { days: a!.delivery_days, window: a!.delivery_window ?? 'late_morning' } }).eq('id', householdId)
    }
    const invited: Invited[] = []
    if (isOwner) {
      for (const p of a!.people) {
        if (p.me || !p.email?.trim()) continue
        const { error } = await supabase.rpc('invite_by_email', { p_household: householdId, p_email: p.email.trim(), p_name: p.name.trim() })
        if (!error) invited.push({ name: p.name, email: p.email.trim().toLowerCase() })
        else if (!/household_not_approved/.test(error.message)) throw new Error(`Invite for ${p.name}: ${error.message}`)
      }
    }
    setDone(invited)
  }

  if (done) return <Done invited={done} onClose={onClose} />

  return (
    <main className="app wizard">
      <header className="wizard-top">
        <button className="btn ghost small" onClick={step === 0 ? onClose : () => setStep(step - 1)}>{step === 0 ? 'Close' : '← Back'}</button>
        <span className="small muted">{step + 1} of {STEPS.length} · {STEPS[step]}</span>
      </header>
      <div className="progress"><div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>

      {step === 0 && (
        <section className="stack wz">
          <h1>Who eats along?</h1>
          <p className="muted">Everyone who eats from this kitchen. Add an email and they get an invite to the app.</p>
          {a.people.map((p, i) => (
            <div key={i} className="card stack">
              <div className="spread">
                <input type="text" placeholder="Name" value={p.name} maxLength={40} onChange={(e) => setPerson(i, { name: e.target.value })} style={{ flex: 1 }} />
                {!p.me && <button className="btn ghost small" onClick={() => set({ people: a.people.filter((_, j) => j !== i) })}>Remove</button>}
              </div>
              {p.me
                ? <p className="small muted">That's you ({myEmail})</p>
                : <input type="email" placeholder="Email (optional, sends an invite)" value={p.email ?? ''} autoComplete="off"
                    onChange={(e) => setPerson(i, { email: e.target.value })} disabled={!isOwner} />}
              <div className="row">
                <label className="mini">Age<input type="number" inputMode="numeric" value={p.age ?? ''} onChange={(e) => setPerson(i, { age: num(e.target.value) })} /></label>
                <label className="mini">Height cm<input type="number" inputMode="numeric" value={p.height_cm ?? ''} onChange={(e) => setPerson(i, { height_cm: num(e.target.value) })} /></label>
                <label className="mini">Weight kg<input type="number" inputMode="decimal" value={p.weight_kg ?? ''} onChange={(e) => setPerson(i, { weight_kg: num(e.target.value) })} /></label>
              </div>
            </div>
          ))}
          <button className="btn secondary" onClick={() => set({ people: [...a.people, { name: '' }] })}>+ Add someone</button>
          {!isOwner && <p className="small muted">Only the household owner can invite people.</p>}
        </section>
      )}

      {step === 1 && (
        <section className="stack wz">
          <h1>Goals</h1>
          <p className="muted">So portions and calories fit each person.</p>
          {a.people.map((p, i) => (
            <div key={i} className="card stack">
              <h3>{p.name || 'Someone'}</h3>
              <span className="small muted">How active?</span>
              <Chips options={ACTIVITY} value={p.activity ? [p.activity] : []} onPick={(v) => setPerson(i, { activity: v })} />
              <span className="small muted">Goal</span>
              <Chips options={GOALS} value={p.goal ? [p.goal] : []} onPick={(v) => setPerson(i, { goal: v })} />
              {p.goal === 'Lose weight' && (
                <label className="mini">How many kg?<input type="number" inputMode="numeric" value={p.goal_kg ?? ''} onChange={(e) => setPerson(i, { goal_kg: num(e.target.value) })} /></label>
              )}
            </div>
          ))}
        </section>
      )}

      {step === 2 && (
        <section className="stack wz">
          <h1>Cooking</h1>
          <h3>Most time for dinner, on a normal day</h3>
          <Chips options={COOK_MINUTES.map((m) => (m === 45 ? '45+ min' : `${m} min`))}
            value={a.cook_minutes ? [a.cook_minutes === 45 ? '45+ min' : `${a.cook_minutes} min`] : []}
            onPick={(v) => set({ cook_minutes: parseInt(v, 10) })} />
          <h3>What do you have?</h3>
          <Chips options={APPLIANCES} value={a.appliances ?? []} onPick={(v) => toggle('appliances', v)} multi />
          <h3>Chopping and prep</h3>
          <Chips options={CUTTING} value={a.cutting ? [a.cutting] : []} onPick={(v) => set({ cutting: v })} />
        </section>
      )}

      {step === 3 && (
        <section className="stack wz">
          <h1>Your meals</h1>
          <p className="muted">Tap all that fit.</p>
          <h3>Breakfast</h3>
          <Chips options={BREAKFAST} value={a.breakfast_styles ?? []} onPick={(v) => toggle('breakfast_styles', v)} multi />
          <h3>Lunch</h3>
          <Chips options={LUNCH} value={a.lunch_styles ?? []} onPick={(v) => toggle('lunch_styles', v)} multi />
          <h3>Dinner</h3>
          <Chips options={DINNER} value={a.dinner_styles ?? []} onPick={(v) => toggle('dinner_styles', v)} multi />
        </section>
      )}

      {step === 4 && (
        <section className="stack wz">
          <h1>What do you like?</h1>
          <p className="muted">Tap once for 👍, twice for 👎, three times to clear. Skip any you don't know.</p>
          {photos.length > 0 && (
            <div className="taste-grid">
              {photos.map((r) => {
                const t = a.tastes?.[r.slug]
                const cycle = () => {
                  const nextT: Taste | undefined = !t ? 'like' : t === 'like' ? 'dislike' : undefined
                  const tastes = { ...(a.tastes ?? {}) }
                  if (nextT) tastes[r.slug] = nextT; else delete tastes[r.slug]
                  set({ tastes })
                }
                return (
                  <button key={r.slug} className={`taste ${t ?? ''}`} onClick={cycle}>
                    <img src={photoUrl(r.photo_path) ?? ''} alt="" loading="lazy" />
                    <span className="label">{r.title}</span>
                    {t && <span className="mark">{t === 'like' ? '👍' : '👎'}</span>}
                  </button>
                )
              })}
            </div>
          )}
          <label>Favourite dishes or cuisines<textarea value={a.likes ?? ''} onChange={(e) => set({ likes: e.target.value })} placeholder="e.g. Thai curry, lasagne, anything with chicken" /></label>
          <label>Really don't like<textarea value={a.dislikes ?? ''} onChange={(e) => set({ dislikes: e.target.value })} placeholder="e.g. fish for Jimmy, olives, mushrooms" /></label>
        </section>
      )}

      {step === 5 && (
        <section className="stack wz">
          <h1>Avoid & diet</h1>
          <h3>Can't or won't eat</h3>
          <Chips options={AVOID} value={a.avoid ?? []} onPick={(v) => toggle('avoid', v)} multi />
          <input type="text" value={a.allergies ?? ''} onChange={(e) => set({ allergies: e.target.value })} placeholder="Anything else (allergies, who it's for)" />
          <h3>Diet</h3>
          <Chips options={DIET} value={a.diet_tags ?? []} onPick={(v) => toggle('diet_tags', v)} multi />
          <input type="text" value={a.diet ?? ''} onChange={(e) => set({ diet: e.target.value })} placeholder="In your own words (optional)" />
        </section>
      )}

      {step === 6 && (
        <section className="stack wz">
          <h1>Groceries</h1>
          <h3>Do you order at Picnic?</h3>
          <Chips options={['Yes, Picnic', 'No, I shop myself']} value={a.picnic === undefined ? [] : [a.picnic ? 'Yes, Picnic' : 'No, I shop myself']}
            onPick={(v) => set({ picnic: v.startsWith('Yes') })} />
          {a.picnic === true && <p className="small muted">The cart gets filled for you; you only pick a slot and tap order. Linking your Picnic account is done once with Jimmy.</p>}
          {a.picnic === false && <p className="small muted">You get a shopping list in the Groceries tab.</p>}
          <h3>{a.picnic ? 'Delivery days' : 'Shopping days'}</h3>
          <div className="chips">
            {DAYS.map(([k, label]) => (
              <button key={k} type="button" className={`chip ${a.delivery_days?.includes(k) ? 'on' : ''}`} onClick={() => toggle('delivery_days', k)}>{label}</button>
            ))}
          </div>
          {a.picnic && (
            <>
              <h3>Best time</h3>
              <div className="chips">
                {WINDOWS.map(([k, label]) => (
                  <button key={k} type="button" className={`chip ${a.delivery_window === k ? 'on' : ''}`} onClick={() => set({ delivery_window: k })}>{label}</button>
                ))}
              </div>
            </>
          )}
          <h3>Budget per week</h3>
          <div className="row">
            <span>€</span>
            <input type="number" inputMode="numeric" value={a.budget_week ?? ''} onChange={(e) => set({ budget_week: num(e.target.value) })} placeholder="e.g. 120" style={{ maxWidth: 120 }} />
          </div>
        </section>
      )}

      {step === 7 && (
        <section className="stack wz">
          <h1>Almost done</h1>
          <label>Anything else the planner should know?<textarea value={a.extra ?? ''} onChange={(e) => set({ extra: e.target.value })}
            placeholder="e.g. we have 3 cats, Laura trains on Tuesdays, no cooking on Fridays" /></label>
          <div className="card stack">
            <Line k="People" v={a.people.map((p) => p.name + (p.email && !p.me ? ' ✉' : '')).join(', ')} />
            <Line k="Cooking" v={[a.cook_minutes && `${a.cook_minutes} min`, ...(a.appliances ?? [])].filter(Boolean).join(', ')} />
            <Line k="Meals" v={[...(a.breakfast_styles ?? []), ...(a.lunch_styles ?? []), ...(a.dinner_styles ?? [])].join(', ')} />
            <Line k="Likes" v={`${Object.values(a.tastes ?? {}).filter((t) => t === 'like').length} dishes 👍, ${Object.values(a.tastes ?? {}).filter((t) => t === 'dislike').length} 👎`} />
            <Line k="Avoid" v={[...(a.avoid ?? []), a.allergies].filter(Boolean).join(', ')} />
            <Line k="Diet" v={[...(a.diet_tags ?? []), a.diet].filter(Boolean).join(', ')} />
            <Line k="Groceries" v={[a.picnic === undefined ? '' : a.picnic ? 'Picnic' : 'own shopping', (a.delivery_days ?? []).join(' + '), a.budget_week ? `€${a.budget_week}/week` : ''].filter(Boolean).join(', ')} />
          </div>
          <p className="small muted">After saving, the planner reads this within the hour and tells you under Home what it understood, with questions if anything is unclear.</p>
        </section>
      )}

      {error && <p className="error">{error}</p>}
      <div className="wizard-bottom">
        <button className="btn" disabled={busy} onClick={next}>{busy ? 'Saving…' : step === STEPS.length - 1 ? 'Save profile' : 'Next'}</button>
      </div>
    </main>
  )
}

function Chips({ options, value, onPick, multi }: { options: string[]; value: string[]; onPick: (v: string) => void; multi?: boolean }) {
  return (
    <div className="chips" role={multi ? 'group' : 'radiogroup'}>
      {options.map((o) => (
        <button key={o} type="button" className={`chip ${value.includes(o) ? 'on' : ''}`} onClick={() => onPick(o)}>{o}</button>
      ))}
    </div>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return <div className="spread small"><span className="muted">{k}</span><span style={{ textAlign: 'right' }}>{v || '–'}</span></div>
}

function Done({ invited, onClose }: { invited: Invited[]; onClose: () => void }) {
  const app = `${location.origin}${import.meta.env.BASE_URL}`
  async function share(p: Invited) {
    const text = `Hi ${p.name}! Join our household in Hello Klaver for the weekly menu and groceries. Open ${app}, add it to your home screen, and tap Continue with ${p.email} and a password of your choice.`
    if (navigator.share) await navigator.share({ title: 'Hello Klaver', text }).catch(() => {})
    else await navigator.clipboard.writeText(text)
  }
  return (
    <main className="app">
      <div className="center">
        <div className="stack" style={{ maxWidth: 380, gap: 16 }}>
          <h1>Saved 🍀</h1>
          <p>The planner reads your profile within the hour. Under <b>Home</b> you'll see what it understood, and any questions it has.</p>
          {invited.length > 0 && (
            <div className="card stack" style={{ textAlign: 'left' }}>
              <h3>Invites</h3>
              <p className="small muted">These people can now create their account with their email, and land in your household straight away. Send them the link:</p>
              {invited.map((p) => (
                <div key={p.email} className="spread">
                  <span>{p.name}<br /><span className="small muted">{p.email}</span></span>
                  <button className="btn secondary small" onClick={() => share(p)}>Send invite</button>
                </div>
              ))}
            </div>
          )}
          <button className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
    </main>
  )
}
