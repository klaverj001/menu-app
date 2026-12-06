import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import {
  ACTIVITY, APPLIANCES, AVOID, BREAKFAST, COOK_MINUTES, CUTTING, DAYS, DIET, DINNER, GOALS, LUNCH, SHOPS, WINDOWS,
  label, labels, type Answers, type Option, type Person, type Shop, type Taste,
} from '../lib/profile'
import { shareInvite, initials } from '../screens/Household'
import { BackIcon, CheckIcon, HeartIcon, PlusIcon, XIcon } from './Icons'
import { Field, Photo } from './ui'
import { useStoreChoice } from './useStoreChoice'
import type { Store } from '../lib/shop'

type Props = { householdId: string; myName: string; myEmail: string; isOwner: boolean; startStep?: number; onClose: () => void }
type TastePhoto = { slug: string; title: string; photo_path: string; meals: string[] | null; base: string | null }
type Invited = { name: string; email: string }

const STEPS = ['Wie eet mee', 'Doelen', 'Koken', 'Maaltijden', 'Smaak', 'Vermijden', 'Boodschappen', 'Klaar']
const TASTE = 4   // the taste picker step
const PAGE = 24
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Step-by-step profile setup. Saves as you go; the planner on Jimmy's PC reads it when you finish. */
export default function ProfileWizard({ householdId, myName, myEmail, isOwner, startStep = 0, onClose }: Props) {
  const [a, setA] = useState<Answers | null>(null)
  const [step, setStep] = useState(startStep)
  const [photos, setPhotos] = useState<TastePhoto[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Invited[] | null>(null)
  const [linked, setLinked] = useState(false)
  // The store is household-wide: the owner's pick switches it right away, like under Huishouden (Picnic: link first).
  const { choose: chooseStore, linkSheet } = useStoreChoice({ householdId, store: a?.store === 'self' ? null : (a?.store ?? null) as Store | null,
    picnicLinked: linked, onError: (text) => setError(text),
    onChanged: (st) => { if (st === 'picnic') setLinked(true); setA((cur) => cur && { ...cur, store: st ?? 'self', picnic: st === 'picnic' }) } })

  useEffect(() => {
    Promise.all([
      supabase.from('profiles').select('answers').eq('household_id', householdId).maybeSingle(),
      supabase.from('households').select('store, picnic_linked').eq('id', householdId).maybeSingle(),
    ]).then(([{ data }, { data: h }]) => {
      const saved = (data?.answers ?? {}) as Partial<Answers>
      // The household's store (Huishouden) wins; older answers only knew Picnic yes/no.
      setLinked(!!h?.picnic_linked)
      const store: Shop | undefined = h ? (h.store ?? 'self') : saved.store ?? (saved.picnic === undefined ? undefined : saved.picnic ? 'picnic' : 'self')
      // "me" is whoever is filling this in now: the person with my display name (added first if missing).
      let people = (saved.people ?? []).map((p) => ({ ...p, me: p.name === myName }))
      if (!people.some((p) => p.me)) people = [{ name: myName, me: true }, ...people]
      setA({ appliances: ['Oven', 'Microwave'], ...saved, people, store })
    })
    supabase.from('recipes').select('slug, title, photo_path, meals, base').not('photo_path', 'is', null).order('title').limit(300).then(({ data }) => {
      const seen = new Set<string>()
      setPhotos(mixed(((data ?? []) as TastePhoto[]).filter((r) => !seen.has(r.slug) && seen.add(r.slug))))
    })
  }, [householdId, myName])

  if (!a) return <main className="app bare"><div className="skel" style={{ height: 6 }} /><div className="skel" style={{ height: 240 }} /></main>

  const set = (patch: Partial<Answers>) => setA({ ...a, ...patch })
  const setPerson = (i: number, patch: Partial<Person>) => set({ people: a.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const toggle = (key: keyof Answers, value: string) => {
    const list = (a[key] as string[] | undefined) ?? []
    set({ [key]: list.includes(value) ? list.filter((x) => x !== value) : [...list, value] } as Partial<Answers>)
  }
  const num = (v: string) => (v === '' ? undefined : Number(v))
  const pickShop = (v: string) => chooseStore(v === 'self' ? null : v as Store)
  const delivered = a.store === 'ah' || a.store === 'picnic'
  const meIdx = a.people.findIndex((p) => p.me)
  const myTastes = a.people[meIdx]?.tastes ?? (meIdx === 0 ? a.tastes : undefined) ?? {}
  const setTaste = (slug: string, t: Taste) => {
    const tastes = { ...myTastes }
    if (tastes[slug] === t) delete tastes[slug]; else tastes[slug] = t
    setPerson(meIdx, { tastes })
  }
  const likes = Object.values(myTastes).filter((t) => t === 'like').length
  const dislikes = Object.values(myTastes).filter((t) => t === 'dislike').length

  async function save(final: boolean) {
    const people = a!.people.map(({ me: _me, ...p }) => p)
    const answers = { ...a!, people, ...(final ? { completed_at: new Date().toISOString() } : {}) }
    const { data: u } = await supabase.auth.getUser()
    const row: Record<string, unknown> = { answers, updated_by: u.user?.id }
    if (final) row.updated_at = new Date().toISOString()
    const { error } = await supabase.from('profiles').update(row).eq('household_id', householdId)
    if (error) throw error
  }

  async function next() {
    setError(null)
    if (step === 0 && a!.people.some((p) => !p.name.trim())) { setError('Geef iedereen een naam.'); return }
    if (step === 0 && a!.people.some((p) => p.email && !EMAIL.test(p.email.trim()))) { setError('Een van de e-mailadressen klopt niet helemaal.'); return }
    setBusy(true)
    try {
      if (step < STEPS.length - 1) { await save(false); setStep(step + 1); window.scrollTo(0, 0) }
      else await finish()
    } catch (e) { setError(friendly(e)) }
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
        const { data, error } = await supabase.rpc('invite_by_email', { p_household: householdId, p_email: p.email.trim(), p_name: p.name.trim() })
        if (!error && data) invited.push({ name: p.name, email: p.email.trim().toLowerCase() })
        else if (error && !/household_not_approved/.test(error.message)) throw error
      }
    }
    setDone(invited)
  }

  if (done) return <Done invited={done} onClose={onClose} />
  const go = (s: number) => { setStep(s); window.scrollTo(0, 0) }

  return (
    <main className="app bare wizard">
      <header className="wizard-top">
        <button className="back" onClick={step === 0 ? onClose : () => go(step - 1)} aria-label={step === 0 ? 'Sluiten' : 'Terug'}><BackIcon /></button>
        <span className="caption">{step + 1} van {STEPS.length}</span>
      </header>
      <div className="progress" role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={STEPS.length}>
        <div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
      </div>

      {step === 0 && (
        <section className="wz">
          <h1>Wie eet mee?</h1>
          <p className="lead">Iedereen die hier mee-eet. Met een e-mailadres krijgen ze een uitnodiging.</p>
          {a.people.map((p, i) => (
            <div key={i} className="card">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <span className="avatar lg">{initials(p.name || '?')}</span>
                <div className="grow" style={{ flex: 1 }}>
                  <Field label="Naam"><input type="text" value={p.name} maxLength={40} onChange={(e) => setPerson(i, { name: e.target.value })} /></Field>
                </div>
              </div>
              {p.me
                ? <p className="small muted">Dat ben jij ({myEmail})</p>
                : isOwner && (
                  <Field label="E-mailadres" help="Optioneel: dan krijgt diegene een uitnodiging.">
                    <input type="email" value={p.email ?? ''} autoComplete="off" onChange={(e) => setPerson(i, { email: e.target.value })} />
                  </Field>
                )}
              <span className="small muted">Optioneel: voor de juiste porties</span>
              <div className="trio">
                <Field label="Leeftijd"><input type="number" inputMode="numeric" value={p.age ?? ''} onChange={(e) => setPerson(i, { age: num(e.target.value) })} /></Field>
                <Field label="Lengte"><span className="suffix"><input type="number" inputMode="numeric" value={p.height_cm ?? ''} onChange={(e) => setPerson(i, { height_cm: num(e.target.value) })} /><span>cm</span></span></Field>
                <Field label="Gewicht"><span className="suffix"><input type="number" inputMode="decimal" value={p.weight_kg ?? ''} onChange={(e) => setPerson(i, { weight_kg: num(e.target.value) })} /><span>kg</span></span></Field>
              </div>
              {!p.me && <button className="btn ghost small" style={{ justifySelf: 'start', color: 'var(--danger)' }} onClick={() => set({ people: a.people.filter((_, j) => j !== i) })}>Verwijderen</button>}
            </div>
          ))}
          <button className="btn secondary" onClick={() => set({ people: [...a.people, { name: '' }] })}><PlusIcon />Iemand toevoegen</button>
        </section>
      )}

      {step === 1 && (
        <section className="wz">
          <h1>Doelen</h1>
          <p className="lead">Zo passen de porties bij iedereen.</p>
          {a.people.map((p, i) => (
            <div key={i} className="card">
              <h3>{p.name || 'Iemand'}</h3>
              <div className="group"><span className="small muted">Hoe actief?</span>
                <Chips options={ACTIVITY} value={p.activity ? [p.activity] : []} onPick={(v) => setPerson(i, { activity: v })} /></div>
              <div className="group"><span className="small muted">Doel</span>
                <Chips options={GOALS} value={p.goal ? [p.goal] : []} onPick={(v) => setPerson(i, { goal: v })} /></div>
              {p.goal === 'Lose weight' && (
                <Field label="Hoeveel kilo eraf?"><span className="suffix" style={{ maxWidth: 140 }}><input type="number" inputMode="numeric" value={p.goal_kg ?? ''} onChange={(e) => setPerson(i, { goal_kg: num(e.target.value) })} /><span>kg</span></span></Field>
              )}
            </div>
          ))}
        </section>
      )}

      {step === 2 && (
        <section className="wz">
          <h1>Koken</h1>
          <div className="group"><h3>Hoeveel tijd voor het avondeten?</h3>
            <Chips options={COOK_MINUTES} value={a.cook_minutes ? [String(a.cook_minutes)] : []} onPick={(v) => set({ cook_minutes: Number(v) })} /></div>
          <div className="group"><h3>Wat hebben jullie in de keuken?</h3>
            <Chips options={APPLIANCES} value={a.appliances ?? []} onPick={(v) => toggle('appliances', v)} multi /></div>
          <div className="group"><h3>Snijden en voorbereiden</h3>
            <Chips options={CUTTING} value={a.cutting ? [a.cutting] : []} onPick={(v) => set({ cutting: v })} /></div>
        </section>
      )}

      {step === 3 && (
        <section className="wz">
          <h1>Maaltijden</h1>
          <p className="lead">Tik alles aan wat past.</p>
          <div className="group"><h3>Ontbijt</h3><Chips options={BREAKFAST} value={a.breakfast_styles ?? []} onPick={(v) => toggle('breakfast_styles', v)} multi /></div>
          <div className="group"><h3>Lunch</h3><Chips options={LUNCH} value={a.lunch_styles ?? []} onPick={(v) => toggle('lunch_styles', v)} multi /></div>
          <div className="group"><h3>Avondeten</h3><Chips options={DINNER} value={a.dinner_styles ?? []} onPick={(v) => toggle('dinner_styles', v)} multi /></div>
        </section>
      )}

      {step === TASTE && (
        <section className="wz">
          <h1>Jouw smaak</h1>
          <p className="lead">Tik <b>Lekker</b> of <b>Liever niet</b>. Twijfel je? Sla hem over.</p>
          <div className="tiles">
            {photos === null && Array.from({ length: 6 }, (_, i) => <div key={i} className="skel" style={{ aspectRatio: '4 / 4.4' }} />)}
            {photos?.slice(0, shown).map((r) => {
              const t = myTastes[r.slug]
              return (
                <div key={r.slug} className={`tile ${t ?? ''}`}>
                  <Photo path={r.photo_path} />
                  {t && <span className="badge">{t === 'like' ? <HeartIcon filled /> : <XIcon />}</span>}
                  <span className="t">{r.title}</span>
                  <div className="votes">
                    <button className={t === 'like' ? 'on-like' : ''} aria-pressed={t === 'like'} onClick={() => setTaste(r.slug, 'like')}><HeartIcon filled={t === 'like'} />Lekker</button>
                    <button className={t === 'dislike' ? 'on-dislike' : ''} aria-pressed={t === 'dislike'} onClick={() => setTaste(r.slug, 'dislike')}><XIcon />Liever niet</button>
                  </div>
                </div>
              )
            })}
          </div>
          {photos && photos.length > shown && <button className="btn secondary" onClick={() => setShown(shown + PAGE)}>Meer gerechten</button>}
          <Field label="Favoriete gerechten of keukens"><textarea value={a.likes ?? ''} onChange={(e) => set({ likes: e.target.value })} placeholder="Bijv. Thaise curry, lasagne, alles met kip" /></Field>
          <Field label="Echt niet lekker"><textarea value={a.dislikes ?? ''} onChange={(e) => set({ dislikes: e.target.value })} placeholder="Bijv. vis voor Jimmy, olijven, champignons" /></Field>
          {(likes > 0 || dislikes > 0) && <div className="counter"><span className="pill">{likes} lekker · {dislikes} liever niet</span></div>}
        </section>
      )}

      {step === 5 && (
        <section className="wz">
          <h1>Vermijden & dieet</h1>
          <div className="group"><h3>Wat eten jullie niet?</h3>
            <Chips options={AVOID} value={a.avoid ?? []} onPick={(v) => toggle('avoid', v)} multi /></div>
          <Field label="Nog iets? Allergieën, en voor wie" ><input type="text" value={a.allergies ?? ''} onChange={(e) => set({ allergies: e.target.value })} /></Field>
          <div className="group"><h3>Dieet</h3>
            <Chips options={DIET} value={a.diet_tags ?? []} onPick={(v) => toggle('diet_tags', v)} multi /></div>
          <Field label="In je eigen woorden (optioneel)"><input type="text" value={a.diet ?? ''} onChange={(e) => set({ diet: e.target.value })} /></Field>
        </section>
      )}

      {step === 6 && (
        <section className="wz">
          <h1>Boodschappen</h1>
          <div className="group"><h3>Waar doen jullie boodschappen?</h3>
            {isOwner
              ? <><Chips options={SHOPS} value={a.store ? [a.store] : []} onPick={pickShop} />{linkSheet}</>
              : <p className="small muted">{a.store ? `Bij ${label(SHOPS, a.store)}.` : 'Nog niet gekozen.'} Dat kiest de eigenaar van het huishouden.</p>}
            {delivered && <p className="small muted">De planner zet per bezorging een {label(SHOPS, a.store!)}-mandje klaar. Jij haalt weg wat je nog hebt en bestelt met één tik.</p>}
            {a.store === 'self' && <p className="small muted">Je krijgt een boodschappenlijst in het Winkelmandje.</p>}
          </div>
          <div className="group"><h3>{delivered ? 'Op welke dagen willen jullie de boodschappen laten bezorgen?' : 'Op welke dagen doen jullie boodschappen?'}</h3>
            <p className="small muted">Elke {delivered ? 'bezorging' : 'boodschappendag'} koopt in voor de maaltijden tot de volgende. Twee dagen per week houdt alles vers.</p>
            <Chips options={DAYS} value={a.delivery_days ?? []} onPick={(v) => toggle('delivery_days', v)} multi /></div>
          {delivered && (
            <div className="group"><h3>Liefst bezorgd</h3>
              <Chips options={WINDOWS} value={a.delivery_window ? [a.delivery_window] : []} onPick={(v) => set({ delivery_window: v })} /></div>
          )}
          <Field label="Budget per week"><span className="suffix" style={{ maxWidth: 160 }}><input type="number" inputMode="numeric" value={a.budget_week ?? ''} onChange={(e) => set({ budget_week: num(e.target.value) })} placeholder="120" /><span>€</span></span></Field>
        </section>
      )}

      {step === 7 && (
        <section className="wz">
          <h1>Bijna klaar</h1>
          <Field label="Moet de planner nog iets weten?"><textarea value={a.extra ?? ''} onChange={(e) => set({ extra: e.target.value })}
            placeholder="Bijv. we hebben 3 katten, Laura sport op dinsdag, vrijdag nooit koken" /></Field>
          <div className="card summary" style={{ paddingTop: 8, paddingBottom: 8 }}>
            <Line k="Wie" v={a.people.map((p) => p.name + (p.email && !p.me ? ' ✉' : '')).join(', ')} onEdit={() => go(0)} />
            <Line k="Koken" v={[a.cook_minutes && `${a.cook_minutes} min`, ...labels(APPLIANCES, a.appliances)].filter(Boolean).join(', ')} onEdit={() => go(2)} />
            <Line k="Maaltijden" v={[...labels(BREAKFAST, a.breakfast_styles), ...labels(LUNCH, a.lunch_styles), ...labels(DINNER, a.dinner_styles)].join(', ')} onEdit={() => go(3)} />
            <Line k="Smaak" v={`${likes} lekker, ${dislikes} liever niet`} onEdit={() => go(TASTE)} />
            <Line k="Vermijden" v={[...labels(AVOID, a.avoid), a.allergies].filter(Boolean).join(', ')} onEdit={() => go(5)} />
            <Line k="Dieet" v={[...labels(DIET, a.diet_tags), a.diet].filter(Boolean).join(', ')} onEdit={() => go(5)} />
            <Line k="Boodschappen" v={[a.store ? label(SHOPS, a.store) : '', labels(DAYS, a.delivery_days).join(' + '),
              a.delivery_window && label(WINDOWS, a.delivery_window).toLowerCase(), a.budget_week ? `€ ${a.budget_week} per week` : ''].filter(Boolean).join(', ')} onEdit={() => go(6)} />
          </div>
          <p className="small muted">De planner leest dit meestal binnen een paar minuten. Onder <b>Huishouden</b> zie je wat hij ervan begreep.</p>
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="wizard-bottom">
        <div>
          {(step === 1 || step === TASTE) && <button className="btn ghost small" disabled={busy} onClick={next}>Overslaan</button>}
          <button className="btn block" disabled={busy} onClick={next}>{busy ? 'Opslaan…' : step === STEPS.length - 1 ? 'Opslaan' : 'Volgende'}</button>
        </div>
      </div>
    </main>
  )
}

function Chips({ options, value, onPick, multi }: { options: Option[]; value: string[]; onPick: (v: string) => void; multi?: boolean }) {
  return (
    <div className="chips" role={multi ? 'group' : 'radiogroup'}>
      {options.map(([v, text]) => {
        const on = value.includes(v)
        return (
          <button key={v} type="button" className={`chip ${on ? 'on' : ''}`} onClick={() => onPick(v)}
            {...(multi ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on })}>
            {on && <CheckIcon />}{text}
          </button>
        )
      })}
    </div>
  )
}

function Line({ k, v, onEdit }: { k: string; v: string; onEdit: () => void }) {
  return (
    <button className="list-row" onClick={onEdit} style={{ padding: '8px 0' }}>
      <span className="k">{k}</span><span className="v">{v || '–'}</span><span className="small" style={{ color: 'var(--green-700)', fontWeight: 600 }}>Wijzig</span>
    </button>
  )
}

function Done({ invited, onClose }: { invited: Invited[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <main className="app bare">
      <div className="center">
        <div className="stack" style={{ maxWidth: 380, gap: 16, justifyItems: 'center' }}>
          <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
          <h1>Opgeslagen! 🍀</h1>
          <p className="muted">De planner leest jullie profiel meestal binnen een paar minuten. Onder <b>Huishouden</b> zie je wat hij ervan begreep.</p>
          {invited.length > 0 && (
            <div className="card" style={{ textAlign: 'left', width: '100%' }}>
              <h3>Stuur ze de link, dan kunnen ze meteen inloggen:</h3>
              {invited.map((p) => (
                <div key={p.email} className="spread">
                  <span>{p.name}<br /><span className="small muted">{p.email}</span></span>
                  <button className="btn secondary small" onClick={async () => setCopied((await shareInvite(p.name, p.email)) === 'copied')}>Stuur link</button>
                </div>
              ))}
              {copied && <p className="ok">Gekopieerd, plak het in WhatsApp of je mail</p>}
            </div>
          )}
          <button className="btn block" onClick={onClose}>Klaar</button>
        </div>
      </div>
    </main>
  )
}

/** The taste photos in a varied order: one dish of each kind (meal + base: dinner kip, dinner vega, lunch soep,
 *  breakfast kwark, ...) in turn, so every page shows a spread instead of a run of one kind (A-Z put eight chicken
 *  dishes in a row). */
function mixed(list: TastePhoto[]) {
  const groups = new Map<string, TastePhoto[]>()
  for (const r of list) {
    const key = `${r.meals?.[0] ?? 'other'}/${r.base ?? 'other'}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  // Rotate the meals too: dinner, lunch, breakfast, dinner, ... (dinners are the most groups, so they lead).
  const lanes = [...groups.values()].sort((a, b) => b.length - a.length)
  const out: TastePhoto[] = []
  for (let i = 0; out.length < list.length; i++) for (const lane of lanes) if (lane[i]) out.push(lane[i])
  return out
}
