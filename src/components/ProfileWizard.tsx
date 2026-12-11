import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import {
  ACTIVITY, APPLIANCES, AVOID, BREAKFAST, COOK_MINUTES, CUTTING, DAYS, DIET, DINNER, GOALS, LUNCH, MEALS, DEFAULT_MEALS, SHOPS, WINDOWS,
  label, labels, type Answers, type Meal, type Option, type Person, type PersonAnswers, type Progress, type Shop, type Taste,
} from '../lib/profile'
import { shareInvite, initials } from '../screens/Household'
import { BackIcon, CheckIcon, HeartIcon, PlusIcon, XIcon } from './Icons'
import { Field, Photo } from './ui'
import { useStoreChoice } from './useStoreChoice'
import type { Store } from '../lib/shop'

type Props = { householdId: string; userId: string; myName: string; isOwner: boolean; startStep?: string | null; onClose: () => void }
type TastePhoto = { slug: string; title: string; photo_path: string; meals: string[] | null; base: string | null }
type Invited = { name: string; email: string }
type Step = 'who' | 'me' | 'cook' | 'meals' | 'taste' | 'avoid' | 'shop' | 'done'

// Everyone answers their own part on their own phone; the owner also does the household part (who else eats along,
// cooking, dinner, groceries). The planner merges it all into one menu.
const OWNER_STEPS: Step[] = ['who', 'me', 'cook', 'meals', 'taste', 'avoid', 'shop', 'done']
const MEMBER_STEPS: Step[] = ['me', 'meals', 'taste', 'avoid', 'done']
const PAGE = 24
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Step-by-step profile. Saves as you go: your own part only ever as yourself (save_my_answers), the household part
 *  only by the owner, so two phones never overwrite each other. The planner reads it when everyone is done. */
export default function ProfileWizard({ householdId, userId, myName, isOwner, startStep, onClose }: Props) {
  const steps = isOwner ? OWNER_STEPS : MEMBER_STEPS
  const [h, setH] = useState<Answers | null>(null)
  const [mine, setMine] = useState<PersonAnswers | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [at, setAt] = useState(Math.max(0, steps.indexOf(startStep as Step)))
  const [photos, setPhotos] = useState<TastePhoto[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ invited: Invited[]; waiting: string[] } | null>(null)
  const [linked, setLinked] = useState(false)
  // The store is household-wide: the owner's pick switches it right away, like under Huishouden (Picnic: link first).
  const { choose: chooseStore, linkSheet } = useStoreChoice({ householdId, store: h?.store === 'self' ? null : (h?.store ?? null) as Store | null,
    picnicLinked: linked, onError: (text) => setError(text),
    onChanged: (st) => { if (st === 'picnic') setLinked(true); setH((cur) => cur && { ...cur, store: st ?? 'self', picnic: st === 'picnic' }) } })

  useEffect(() => {
    Promise.all([
      supabase.from('profiles').select('answers').eq('household_id', householdId).maybeSingle(),
      supabase.from('households').select('store, picnic_linked').eq('id', householdId).maybeSingle(),
      supabase.from('person_answers').select('answers').eq('household_id', householdId).eq('user_id', userId).maybeSingle(),
      supabase.rpc('profile_progress', { p_household: householdId }),
    ]).then(([{ data }, { data: hh }, { data: own }, { data: prog }]) => {
      const saved = (data?.answers ?? {}) as Partial<Answers>
      setLinked(!!hh?.picnic_linked)
      // The household's store (Huishouden) wins.
      const store: Shop | undefined = hh ? (hh.store ?? 'self') : saved.store
      setH({ appliances: ['Oven', 'Microwave'], ...saved, people: saved.people ?? [], store })
      setMine((own?.answers ?? {}) as PersonAnswers)
      setProgress(prog as Progress)
    })
    supabase.from('recipes').select('slug, title, photo_path, meals, base').not('photo_path', 'is', null).order('title').limit(300).then(({ data }) => {
      const seen = new Set<string>()
      setPhotos(mixed(((data ?? []) as TastePhoto[]).filter((r) => !seen.has(r.slug) && seen.add(r.slug))))
    })
  }, [householdId, userId])

  if (!h || !mine) return <main className="app bare"><div className="skel" style={{ height: 6 }} /><div className="skel" style={{ height: 240 }} /></main>

  const step = steps[at]
  const setHouse = (patch: Partial<Answers>) => setH({ ...h, ...patch })
  const setMe = (patch: Partial<PersonAnswers>) => setMine({ ...mine, ...patch })
  const setPerson = (i: number, patch: Partial<Person>) => setHouse({ people: h.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const myMeals = mine.meals ?? DEFAULT_MEALS
  const toggleIn = (list: string[] | undefined, v: string) => (list ?? []).includes(v) ? (list ?? []).filter((x) => x !== v) : [...(list ?? []), v]
  const num = (v: string) => (v === '' ? undefined : Number(v))
  const pickShop = (v: string) => chooseStore(v === 'self' ? null : v as Store)
  const delivered = h.store === 'ah' || h.store === 'picnic'
  const myTastes = mine.tastes ?? {}
  const setTaste = (slug: string, t: Taste) => {
    const tastes = { ...myTastes }
    if (tastes[slug] === t) delete tastes[slug]; else tastes[slug] = t
    setMe({ tastes })
  }
  const likes = Object.values(myTastes).filter((t) => t === 'like').length
  const dislikes = Object.values(myTastes).filter((t) => t === 'dislike').length
  const others = (progress?.people ?? []).filter((p) => p.user_id !== userId)

  async function saveMine(final: boolean) {
    const { error } = await supabase.rpc('save_my_answers', { p_household: householdId, p_answers: mine, p_final: final })
    if (error) throw error
  }
  async function saveHouse(final: boolean, answers: Answers = h!) {
    const row: Record<string, unknown> = { answers: final ? { ...answers, completed_at: new Date().toISOString() } : answers, updated_by: userId }
    if (final) row.updated_at = new Date().toISOString()
    const { error } = await supabase.from('profiles').update(row).eq('household_id', householdId)
    if (error) throw error
  }

  async function next() {
    setError(null)
    if (step === 'who' && h!.people.some((p) => !p.name.trim())) { setError('Geef iedereen een naam.'); return }
    if (step === 'who' && h!.people.some((p) => p.email && !EMAIL.test(p.email.trim()))) { setError('Een van de e-mailadressen klopt niet helemaal.'); return }
    setBusy(true)
    try {
      if (step !== 'done') {
        await saveMine(false)
        if (isOwner) await saveHouse(false)
        setAt(at + 1); window.scrollTo(0, 0)
      } else await finish()
    } catch (e) { setError(friendly(e)) }
    setBusy(false)
  }

  async function finish() {
    const invited: Invited[] = []
    if (isOwner) {
      // People with an email address answer for themselves: invite them, and they leave the owner's list.
      let people = h!.people
      for (const p of h!.people) {
        if (!p.email?.trim()) continue
        const { data, error } = await supabase.rpc('invite_by_email', { p_household: householdId, p_email: p.email.trim(), p_name: p.name.trim() })
        if (error && !/household_not_approved/.test(error.message)) throw error
        if (!error) { people = people.filter((x) => x !== p); if (data) invited.push({ name: p.name, email: p.email.trim().toLowerCase() }) }
      }
      if (h!.delivery_days?.length) {
        await supabase.from('households').update({ deliveries: { days: h!.delivery_days, window: h!.delivery_window ?? 'late_morning' } }).eq('id', householdId)
      }
      await saveHouse(true, { ...h!, people })
    }
    await saveMine(true)
    const { data: prog } = await supabase.rpc('profile_progress', { p_household: householdId })
    const p = prog as Progress | null
    setDone({ invited, waiting: (p?.people ?? []).filter((x) => !x.done).map((x) => x.name) })
  }

  if (done) return <Done {...done} onClose={onClose} />
  const go = (s: Step) => { setAt(steps.indexOf(s)); window.scrollTo(0, 0) }

  return (
    <main className="app bare wizard">
      <header className="wizard-top">
        <button className="back" onClick={at === 0 ? onClose : () => { setAt(at - 1); window.scrollTo(0, 0) }} aria-label={at === 0 ? 'Sluiten' : 'Terug'}><BackIcon /></button>
        <span className="caption">{at + 1} van {steps.length}</span>
      </header>
      <div className="progress" role="progressbar" aria-valuenow={at + 1} aria-valuemin={1} aria-valuemax={steps.length}>
        <div style={{ width: `${((at + 1) / steps.length) * 100}%` }} />
      </div>

      {step === 'who' && (
        <section className="wz">
          <h1>Wie eet mee?</h1>
          <p className="lead">Iedereen met een eigen account vult zelf zijn deel in: doel, wat ze niet eten en wat ze lekker vinden. De planner voegt het samen tot één menu.</p>
          <div className="card flush">
            <div className="list-row"><span className="avatar">{initials(myName)}</span><span className="grow">{myName}<br /><span className="small muted">Dat ben jij</span></span></div>
            {others.map((p) => (
              <div key={p.name + (p.user_id ?? '')} className="list-row"><span className="avatar">{initials(p.name)}</span>
                <span className="grow">{p.name}<br /><span className="small muted">{p.invited ? 'Uitgenodigd, vult zelf in na het inloggen' : p.done ? 'Heeft het eigen deel ingevuld' : 'Vult het eigen deel zelf in'}</span></span>
                {p.done && <CheckIcon />}</div>
            ))}
          </div>
          {h.people.length > 0 && <h3>Zonder eigen account</h3>}
          {h.people.map((p, i) => (
            <div key={i} className="card">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <span className="avatar lg">{initials(p.name || '?')}</span>
                <div className="grow" style={{ flex: 1 }}>
                  <Field label="Naam"><input type="text" value={p.name} maxLength={40} onChange={(e) => setPerson(i, { name: e.target.value })} /></Field>
                </div>
              </div>
              <Field label="E-mailadres" help="Met een e-mailadres krijgt diegene een uitnodiging en vult het zelf in. Zonder (bijvoorbeeld voor een kind) vul jij het hieronder in.">
                <input type="email" value={p.email ?? ''} autoComplete="off" onChange={(e) => setPerson(i, { email: e.target.value })} />
              </Field>
              {!p.email?.trim() && <>
                <span className="small muted">Optioneel: voor de juiste porties</span>
                <div className="trio">
                  <Field label="Leeftijd"><input type="number" inputMode="numeric" value={p.age ?? ''} onChange={(e) => setPerson(i, { age: num(e.target.value) })} /></Field>
                  <Field label="Lengte"><span className="suffix"><input type="number" inputMode="numeric" value={p.height_cm ?? ''} onChange={(e) => setPerson(i, { height_cm: num(e.target.value) })} /><span>cm</span></span></Field>
                  <Field label="Gewicht"><span className="suffix"><input type="number" inputMode="decimal" value={p.weight_kg ?? ''} onChange={(e) => setPerson(i, { weight_kg: num(e.target.value) })} /><span>kg</span></span></Field>
                </div>
                <div className="group"><span className="small muted">Doel</span>
                  <Chips options={GOALS} value={p.goal ? [p.goal] : []} onPick={(v) => setPerson(i, { goal: v })} /></div>
                <div className="group"><span className="small muted">Eet niet</span>
                  <Chips options={AVOID} value={p.avoid ?? []} onPick={(v) => setPerson(i, { avoid: toggleIn(p.avoid, v) })} multi /></div>
                <Field label="Nog iets? Allergieën, wat diegene niet lust"><input type="text" value={p.allergies ?? ''} onChange={(e) => setPerson(i, { allergies: e.target.value })} /></Field>
              </>}
              <button className="btn ghost small" style={{ justifySelf: 'start', color: 'var(--danger)' }} onClick={() => setHouse({ people: h.people.filter((_, j) => j !== i) })}>Verwijderen</button>
            </div>
          ))}
          <button className="btn secondary" onClick={() => setHouse({ people: [...h.people, { name: '' }] })}><PlusIcon />Iemand toevoegen</button>
        </section>
      )}

      {step === 'me' && (
        <section className="wz">
          <h1>Over jou</h1>
          <p className="lead">Dit is jouw deel, {myName}. Zo passen de porties bij jou.</p>
          <span className="small muted">Optioneel: voor de juiste porties</span>
          <div className="trio">
            <Field label="Leeftijd"><input type="number" inputMode="numeric" value={mine.age ?? ''} onChange={(e) => setMe({ age: num(e.target.value) })} /></Field>
            <Field label="Lengte"><span className="suffix"><input type="number" inputMode="numeric" value={mine.height_cm ?? ''} onChange={(e) => setMe({ height_cm: num(e.target.value) })} /><span>cm</span></span></Field>
            <Field label="Gewicht"><span className="suffix"><input type="number" inputMode="decimal" value={mine.weight_kg ?? ''} onChange={(e) => setMe({ weight_kg: num(e.target.value) })} /><span>kg</span></span></Field>
          </div>
          <div className="group"><h3>Hoe actief ben je?</h3>
            <Chips options={ACTIVITY} value={mine.activity ? [mine.activity] : []} onPick={(v) => setMe({ activity: v })} /></div>
          <div className="group"><h3>Je doel</h3>
            <Chips options={GOALS} value={mine.goal ? [mine.goal] : []} onPick={(v) => setMe({ goal: v })} /></div>
          {mine.goal === 'Lose weight' && (
            <Field label="Hoeveel kilo eraf?"><span className="suffix" style={{ maxWidth: 140 }}><input type="number" inputMode="numeric" value={mine.goal_kg ?? ''} onChange={(e) => setMe({ goal_kg: num(e.target.value) })} /><span>kg</span></span></Field>
          )}
          <div className="group"><h3>Dieet</h3>
            <Chips options={DIET} value={mine.diet_tags ?? []} onPick={(v) => setMe({ diet_tags: toggleIn(mine.diet_tags, v) })} multi /></div>
          <Field label="In je eigen woorden (optioneel)"><input type="text" value={mine.diet ?? ''} onChange={(e) => setMe({ diet: e.target.value })} /></Field>
        </section>
      )}

      {step === 'cook' && (
        <section className="wz">
          <h1>Koken</h1>
          <div className="group"><h3>Hoeveel tijd voor het avondeten?</h3>
            <Chips options={COOK_MINUTES} value={h.cook_minutes ? [String(h.cook_minutes)] : []} onPick={(v) => setHouse({ cook_minutes: Number(v) })} /></div>
          <div className="group"><h3>Wat hebben jullie in de keuken?</h3>
            <Chips options={APPLIANCES} value={h.appliances ?? []} onPick={(v) => setHouse({ appliances: toggleIn(h.appliances, v) })} multi /></div>
          <div className="group"><h3>Snijden en voorbereiden</h3>
            <Chips options={CUTTING} value={h.cutting ? [h.cutting] : []} onPick={(v) => setHouse({ cutting: v })} /></div>
        </section>
      )}

      {step === 'meals' && (
        <section className="wz">
          <h1>Maaltijden</h1>
          <p className="lead">Wat moet de planner voor jou regelen? Alleen daarvoor komen er gerechten in het menu en boodschappen in het mandje.</p>
          <div className="group"><h3>Voor jou</h3>
            <Chips options={MEALS} value={myMeals} onPick={(v) => setMe({ meals: toggleIn(myMeals, v) as Meal[] })} multi /></div>
          {myMeals.includes('breakfast') && <div className="group"><h3>Jouw ontbijt</h3><Chips options={BREAKFAST} value={mine.breakfast_styles ?? []} onPick={(v) => setMe({ breakfast_styles: toggleIn(mine.breakfast_styles, v) })} multi /></div>}
          {myMeals.includes('lunch') && <div className="group"><h3>Jouw lunch</h3><Chips options={LUNCH} value={mine.lunch_styles ?? []} onPick={(v) => setMe({ lunch_styles: toggleIn(mine.lunch_styles, v) })} multi /></div>}
          {isOwner && <div className="group"><h3>Avondeten (voor iedereen)</h3><Chips options={DINNER} value={h.dinner_styles ?? []} onPick={(v) => setHouse({ dinner_styles: toggleIn(h.dinner_styles, v) })} multi /></div>}
        </section>
      )}

      {step === 'taste' && (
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
          <Field label="Jouw favoriete gerechten of keukens"><textarea value={mine.likes ?? ''} onChange={(e) => setMe({ likes: e.target.value })} placeholder="Bijv. Thaise curry, lasagne, alles met kip" /></Field>
          <Field label="Echt niet lekker"><textarea value={mine.dislikes ?? ''} onChange={(e) => setMe({ dislikes: e.target.value })} placeholder="Bijv. vis, olijven, champignons" /></Field>
          {(likes > 0 || dislikes > 0) && <div className="counter"><span className="pill">{likes} lekker · {dislikes} liever niet</span></div>}
        </section>
      )}

      {step === 'avoid' && (
        <section className="wz">
          <h1>Wat eet jij niet?</h1>
          <div className="group"><Chips options={AVOID} value={mine.avoid ?? []} onPick={(v) => setMe({ avoid: toggleIn(mine.avoid, v) })} multi /></div>
          <Field label="Nog iets? Allergieën, of wat je liever niet te veel eet"><input type="text" value={mine.allergies ?? ''} onChange={(e) => setMe({ allergies: e.target.value })} /></Field>
        </section>
      )}

      {step === 'shop' && (
        <section className="wz">
          <h1>Boodschappen</h1>
          <div className="group"><h3>Waar doen jullie boodschappen?</h3>
            <Chips options={SHOPS} value={h.store ? [h.store] : []} onPick={pickShop} />{linkSheet}
            {delivered && <p className="small muted">De planner zet per bezorging een {label(SHOPS, h.store!)}-mandje klaar. Jij haalt weg wat je nog hebt en bestelt met één tik.</p>}
            {h.store === 'self' && <p className="small muted">Je krijgt een boodschappenlijst in het Winkelmandje.</p>}
          </div>
          <div className="group"><h3>{delivered ? 'Op welke dagen willen jullie de boodschappen laten bezorgen?' : 'Op welke dagen doen jullie boodschappen?'}</h3>
            <p className="small muted">Tik zoveel dagen aan als je per week wilt: één dag is één keer per week. Elke {delivered ? 'bezorging' : 'boodschappendag'} koopt in voor de maaltijden tot de volgende.
              Vaker is verser{delivered ? ', minder vaak scheelt bezorgkosten' : ''}.</p>
            <Chips options={DAYS} value={h.delivery_days ?? []} onPick={(v) => setHouse({ delivery_days: toggleIn(h.delivery_days, v) })} multi />
            {(h.delivery_days?.length ?? 0) > 0 && <p className="small"><b>{h.delivery_days!.length}× per week</b></p>}</div>
          {delivered && (
            <div className="group"><h3>Liefst bezorgd</h3>
              <Chips options={WINDOWS} value={h.delivery_window ? [h.delivery_window] : []} onPick={(v) => setHouse({ delivery_window: v })} /></div>
          )}
          <Field label="Budget per week"><span className="suffix" style={{ maxWidth: 160 }}><input type="number" inputMode="numeric" value={h.budget_week ?? ''} onChange={(e) => setHouse({ budget_week: num(e.target.value) })} placeholder="120" /><span>€</span></span></Field>
        </section>
      )}

      {step === 'done' && (
        <section className="wz">
          <h1>Bijna klaar</h1>
          <Field label="Moet de planner nog iets over jou weten?"><textarea value={mine.extra ?? ''} onChange={(e) => setMe({ extra: e.target.value })}
            placeholder="Bijv. ik sport op dinsdag, lunch neem ik mee naar werk, geen kiwi" /></Field>
          {isOwner && <Field label="En over het huishouden?"><textarea value={h.extra ?? ''} onChange={(e) => setHouse({ extra: e.target.value })}
            placeholder="Bijv. we hebben 3 katten, vrijdag nooit koken" /></Field>}
          <div className="card summary" style={{ paddingTop: 8, paddingBottom: 8 }}>
            {isOwner && <Line k="Wie" v={[myName, ...others.map((p) => p.name), ...h.people.map((p) => p.name + (p.email ? ' ✉' : ''))].join(', ')} onEdit={() => go('who')} />}
            <Line k="Jij" v={[mine.goal && label(GOALS, mine.goal), ...labels(DIET, mine.diet_tags)].filter(Boolean).join(', ')} onEdit={() => go('me')} />
            {isOwner && <Line k="Koken" v={[h.cook_minutes && `${h.cook_minutes} min`, ...labels(APPLIANCES, h.appliances)].filter(Boolean).join(', ')} onEdit={() => go('cook')} />}
            <Line k="Maaltijden" v={[labels(MEALS, myMeals).join(' + ') || 'Niets', ...(myMeals.includes('breakfast') ? labels(BREAKFAST, mine.breakfast_styles) : []),
              ...(myMeals.includes('lunch') ? labels(LUNCH, mine.lunch_styles) : []), ...(isOwner ? labels(DINNER, h.dinner_styles) : [])].join(', ')} onEdit={() => go('meals')} />
            <Line k="Smaak" v={`${likes} lekker, ${dislikes} liever niet`} onEdit={() => go('taste')} />
            <Line k="Eet niet" v={[...labels(AVOID, mine.avoid), mine.allergies].filter(Boolean).join(', ')} onEdit={() => go('avoid')} />
            {isOwner && <Line k="Boodschappen" v={[h.store ? label(SHOPS, h.store) : '', labels(DAYS, h.delivery_days).join(' + '),
              h.delivery_window && label(WINDOWS, h.delivery_window).toLowerCase(), h.budget_week ? `€ ${h.budget_week} per week` : ''].filter(Boolean).join(', ')} onEdit={() => go('shop')} />}
          </div>
          <p className="small muted">Als iedereen zijn deel heeft ingevuld, leest de planner het en maakt hij jullie menu. Onder <b>Huishouden</b> zie je wie al klaar is.</p>
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="wizard-bottom">
        <div>
          {step === 'taste' && <button className="btn ghost small" disabled={busy} onClick={next}>Overslaan</button>}
          <button className="btn block" disabled={busy} onClick={next}>{busy ? 'Opslaan…' : step === 'done' ? 'Klaar' : 'Volgende'}</button>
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

function Done({ invited, waiting, onClose }: { invited: Invited[]; waiting: string[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <main className="app bare">
      <div className="center">
        <div className="stack" style={{ maxWidth: 380, gap: 16, justifyItems: 'center' }}>
          <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
          <h1>Opgeslagen! 🍀</h1>
          <p className="muted">{waiting.length
            ? `We wachten nog op ${waiting.join(' en ')}. Zodra iedereen klaar is, maakt de planner jullie menu.`
            : 'Ontvangen! De planner leest het en past het menu aan, meestal binnen 15 minuten. Je krijgt een melding als het klaar is; onder Huishouden zie je dan wat hij ervan begreep.'}</p>
          {invited.length > 0 && (
            <div className="card" style={{ textAlign: 'left', width: '100%' }}>
              <h3>Stuur ze de link, dan kunnen ze inloggen en hun eigen deel invullen:</h3>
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
