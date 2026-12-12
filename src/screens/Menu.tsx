import { Fragment, useCallback, useMemo, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery, Household, Meal, PlanDay, Recipe } from '../lib/types'
import { euros, fmtLong, fmtRelative, fmtShort, fmtWd, parseISO, todayISO } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import StatusBanner from '../components/StatusBanner'
import DietPill from '../components/DietPill'
import RecipeSheet from '../components/RecipeSheet'
import InstallHint from '../components/InstallHint'
import SwapSheet, { type SwapTarget } from '../components/SwapSheet'
import NewMenu, { NewMenuBanner } from '../components/NewMenu'
import DayWishes from '../components/DayWishes'
import { KIND } from '../lib/meals'
import { BagIcon, ClockIcon, FlameIcon, SwapIcon } from '../components/Icons'
import { Photo, Sheet, Toast, type ToastMsg } from '../components/ui'

type Slot = SwapTarget['slot']

export default function MenuScreen({ data, isOwner }: { data: HouseholdData; isOwner: boolean }) {
  const [open, setOpen] = useState<Meal | null>(null)
  const [swap, setSwap] = useState<SwapTarget | null>(null)
  const [awayDay, setAwayDay] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const today = todayISO()

  const visible = useMemo(() => data.days.filter((d) => showPast || d.day >= today), [data.days, showPast, today])
  // The planner is reading the profile or making the first menu (set by the app check for that run; stale after an hour).
  // The menu stays hidden until the run is done, so it appears together with its baskets, never half-built.
  const working = !!data.status && ['planning', 'reading'].includes(data.status.state)
    && Date.now() - Date.parse(data.status.updated_at) < 3600_000
  const weeks = useMemo(() => {
    const out: { name: string; theme: string | null; days: PlanDay[] }[] = []
    for (const d of visible) {
      const name = d.week_name ?? ''
      const last = out[out.length - 1]
      if (last && last.name === name) last.days.push(d)
      else out.push({ name, theme: d.theme, days: [d] })
    }
    return out
  }, [visible])

  const awayNotes = data.notes.filter((n) => n.kind === 'away' && n.status === 'open')
  const awayNote = (day: string) => awayNotes.find((n) => n.from_date && n.from_date <= day && (n.to_date ?? n.from_date) >= day)

  // Not home on a day: not eating at home (dinner goes), and/or not home to take that day's delivery in (the planner
  // moves it to the first day they are home). Two separate notes, so either can be undone on its own.
  const receiveNotes = data.notes.filter((n) => n.kind === 'no_receive' && n.status === 'open')
  const receiveNote = (day: string) => receiveNotes.find((n) => n.from_date === day)
  const online = data.household.store === 'ah' || data.household.store === 'picnic'
  const deliveryOn = (day: string) => online
    ? data.deliveries.find((x) => x.delivers_on === day && !['skipped', 'ordered'].includes(x.status)) : undefined
  const [eatOut, setEatOut] = useState(true)
  const [noReceive, setNoReceive] = useState(true)

  async function markAway(day: string, eat: boolean, receive: boolean) {
    setAwayDay(null)
    const rows = [
      ...(eat ? [{ household_id: data.household.id, kind: 'away', from_date: day, to_date: day, body: 'Niet thuis eten' }] : []),
      ...(receive ? [{ household_id: data.household.id, kind: 'no_receive', from_date: day, to_date: day, body: 'Niet thuis om de bezorging aan te nemen' }] : []),
    ]
    if (!rows.length) return
    const { data: made, error } = await supabase.from('notes').insert(rows).select('id')
    if (error) { setToast({ text: friendly(error) }); return }
    setToast({ text: receive ? 'Genoteerd, de planner verplaatst je bezorging' : 'Genoteerd', undo: () => { for (const r of made ?? []) undoAway(r.id) } })
  }
  function askAway(day: string, eatPossible: boolean) {
    setEatOut(eatPossible); setNoReceive(!!deliveryOn(day)); setAwayDay(day)
  }
  // A day away the planner already took off the menu: "Toch thuis" asks it to put dinner back (a 'home' note).
  const homeNote = (day: string) => data.notes.find((n) => n.kind === 'home' && n.status === 'open' && n.from_date === day)
  async function backHome(day: string) {
    const { data: row, error } = await supabase.from('notes')
      .insert({ household_id: data.household.id, kind: 'home', from_date: day, to_date: day, body: 'Toch thuis eten' }).select('id').single()
    if (error) { setToast({ text: friendly(error) }); return }
    setToast({ text: 'De planner zet het avondeten terug', undo: () => { undoAway(row.id) } })
  }

  async function undoAway(id: string) {
    const { error } = await supabase.from('notes').delete().eq('id', id)
    if (error) setToast({ text: friendly(error) })
  }

  const plan = data.plans.find((p) => p.starts_on <= today && p.ends_on >= today) ?? data.plans[0]
  const recipe = (m: Meal | null) => (m?.recipe ? data.recipes.get(m.recipe) : undefined)

  // Swapping only while that day's groceries can still change: not once they are ordered.
  const ordered = (day: string) => data.deliveries.some((x) => x.status === 'ordered' && x.covers_from && x.covers_to && x.covers_from <= day && x.covers_to >= day)
  const cardProps = { today, recipe, ordered, onOpen: setOpen, onSwap: setSwap }
  // Each coming delivery is shown above the first day it buys for, so it is clear which meals it covers.
  const deliveryFrom = (day: string) => data.deliveries.find((x) => x.status !== 'skipped' && x.delivers_on >= today
    && (x.covers_from ?? x.delivers_on) === day)
  const upcoming = data.days.filter((d) => d.day >= today)
  return (
    <>
      {upcoming.length > 1 && (
        <nav className="day-strip" aria-label="Kies een dag">
          {upcoming.map((d) => (
            <button key={d.day} className={`day-pill ${d.day === today ? 'today' : ''}`}
              onClick={() => document.getElementById(`d-${d.day}`)?.scrollIntoView({ behavior: 'smooth' })}>
              <span className="wd">{fmtWd(d.day)}</span>
              <span className="dn">{parseISO(d.day).getDate()}</span>
              {(d.away || awayNote(d.day)) && <span className="dot" />}
            </button>
          ))}
        </nav>
      )}
      <header className="topbar">
        <h1>Menu</h1>
        <span className="row" style={{ gap: 8 }}>
          <DietPill householdId={data.household.id} onToast={(text) => setToast({ text })} />
          {plan && <span className="pill neutral">{plan.period_label}</span>}
        </span>
      </header>
      <StatusBanner data={data} />
      <NewMenuBanner notes={data.notes} />
      {data.profilePending && plan && !working && (
        <div className="banner" role="status">
          <span className="headline">Je antwoorden zijn binnen</span>
          <p>De planner past je menu erop aan, meestal binnen 15 minuten. Je krijgt een melding als het klaar is.</p>
        </div>
      )}
      {plan && weeks.length > 0 && !working && <NewMenu plan={plan} notes={data.notes} toast={setToast} />}
      <InstallHint />

      {working && (
        <div className="card empty" role="status">
          <span className="spinner" aria-hidden="true" />
          <h2>{data.status!.state === 'reading' ? 'De planner leest jullie profiel' : 'De planner maakt jullie menu'}</h2>
          <p className="muted">{data.status!.state === 'reading'
            ? 'Dat duurt een paar minuten. Daarna begint hij meteen aan jullie eerste menu.'
            : 'Dat duurt meestal 10 tot 15 minuten. Je krijgt een melding zodra het klaar is, en dan staat het hier.'}</p>
        </div>
      )}

      {weeks.length === 0 && !working && (
        <div className="card empty">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
          <h2>Jullie menu komt eraan</h2>
          <p className="muted">Iedereen vult zijn eigen deel van het profiel in. Zodra iedereen klaar is, maakt de planner jullie menu. Onder <b>Huishouden</b> zie je wie al klaar is.</p>
          <a className="btn" href="#/profile">{isOwner ? 'Profiel invullen' : 'Vul je eigen deel in'}</a>
        </div>
      )}

      {!working && weeks.map((w) => (
        <section key={w.name + w.days[0].day} className="section">
          <div className="week-title"><h3>{w.name}</h3>{w.theme && <span className="theme">{w.theme}</span>}</div>
          {w.days.map((d) => {
            const note = awayNote(d.day)
            const away = d.away || !!note
            const delivery = deliveryFrom(d.day)
            return (
              <Fragment key={d.day}>
              {delivery && <DeliveryCard d={delivery} store={data.household.store} />}
              <div id={`d-${d.day}`} className={`day ${d.day < today ? 'past' : ''}`}>
                <div className="day-head">
                  <h2>{fmtRelative(d.day)}</h2>
                  {d.day >= today && ((!away && d.dinner) || (deliveryOn(d.day) && !receiveNote(d.day))) &&
                    <button className="btn ghost small" onClick={() => askAway(d.day, !away && !!d.dinner)}>Niet thuis?</button>}
                </div>
                <DayWishes day={d.day} notes={data.notes} toast={setToast} />
                {away
                  ? (
                    <div className="away-strip">
                      {homeNote(d.day)
                        ? <span>Toch thuis: de planner zet het avondeten terug, meestal binnen een paar minuten.</span>
                        : <span>Niet thuis eten</span>}
                      {note && note.status === 'open'
                        ? <button className="btn ghost small" onClick={() => undoAway(note.id)}>Ongedaan maken</button>
                        : homeNote(d.day)
                          ? <button className="btn ghost small" onClick={() => undoAway(homeNote(d.day)!.id)}>Ongedaan maken</button>
                          : d.day >= today && <button className="btn ghost small" onClick={() => backHome(d.day)}>Toch thuis</button>}
                    </div>
                  )
                  : <MealCard d={d} slot="dinner" {...cardProps} />}
                {(() => {
                  const rn = receiveNote(d.day)
                  return rn && (
                    <div className="away-strip">
                      <span>Niet thuis om de bezorging aan te nemen. De planner verplaatst hem naar de eerste dag dat je thuis bent.</span>
                      <button className="btn ghost small" onClick={() => undoAway(rn.id)}>Ongedaan maken</button>
                    </div>
                  )
                })()}
                {(d.breakfast || d.lunch) && (
                  <div className="halves">
                    <MealCard d={d} slot="breakfast" half {...cardProps} />
                    <MealCard d={d} slot="lunch" half {...cardProps} />
                  </div>
                )}
              </div>
              </Fragment>
            )
          })}
        </section>
      ))}

      {data.days.some((d) => d.day < today) && (
        <button className="btn ghost small" style={{ justifySelf: 'center' }} onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Eerdere dagen verbergen' : 'Eerdere dagen tonen'}
        </button>
      )}

      {awayDay && (
        <Sheet label="Niet thuis eten" onClose={() => setAwayDay(null)}>
          <div className="body top stack" style={{ gap: 12 }}>
            <h2>Niet thuis op {fmtLong(awayDay)}?</h2>
            {(() => {
              const day = data.days.find((x) => x.day === awayDay)
              const canEat = !!day?.dinner && !day.away && !awayNote(awayDay)
              const del = deliveryOn(awayDay)
              const canReceive = !!del && !receiveNote(awayDay)
              if (!canReceive) return (
                <>
                  <p className="muted">Dan gaat het avondeten van die dag van de lijst. Ontbijt en lunch blijven staan.</p>
                  <button className="btn block" onClick={() => markAway(awayDay, true, false)}>Ja, niet thuis eten</button>
                </>
              )
              return (
                <>
                  <p className="muted">Op deze dag komt je bezorging. Wat klopt er?</p>
                  {canEat && (
                    <label className="check-row"><input type="checkbox" checked={eatOut} onChange={(e) => setEatOut(e.target.checked)} />
                      <span><b>Niet thuis eten</b><br /><span className="small muted">Het avondeten gaat van de lijst.</span></span></label>
                  )}
                  <label className="check-row"><input type="checkbox" checked={noReceive} onChange={(e) => setNoReceive(e.target.checked)} />
                    <span><b>Niet thuis om de bezorging aan te nemen</b><br /><span className="small muted">De planner verplaatst hem naar de eerste dag daarna dat je thuis bent.</span></span></label>
                  <button className="btn block" disabled={!(canEat && eatOut) && !noReceive} onClick={() => markAway(awayDay, canEat && eatOut, noReceive)}>Doorgeven</button>
                </>
              )
            })()}
            <button className="btn ghost block" onClick={() => setAwayDay(null)}>Toch wel thuis</button>
          </div>
        </Sheet>
      )}
      {swap && <SwapSheet householdId={data.household.id} target={swap} onClose={() => setSwap(null)} onSwapped={(title, undo) => setToast({ text: `Veranderd in ${title}`, undo })}
        onWished={() => setToast({ text: 'Wens doorgegeven aan de planner' })} />}
      {open && <RecipeSheet meal={open} recipe={recipe(open)} onClose={() => setOpen(null)} />}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

type CardProps = { d: PlanDay; slot: Slot; half?: boolean; today: string; recipe: (m: Meal | null) => Recipe | undefined
  ordered: (day: string) => boolean
  onOpen: (m: Meal) => void; onSwap: (t: SwapTarget) => void }

function MealCard({ d, slot, half, today, recipe, ordered, onOpen, onSwap }: CardProps) {
  const meal = d[slot]
  if (!meal) return null
  const r = recipe(meal)
  const canSwap = d.day >= today && !meal.again && !ordered(d.day)
  return (
    <article className={`dish ${half ? 'half' : ''}`}>
      <button className="open" onClick={() => onOpen(meal)} aria-label={`${KIND[slot]}: ${meal.title}`}>
        <Photo path={r?.photo_path} priority={!half && d.day === today} />
        <span className="txt">
          <span className="title">{meal.title}</span>
          {!half && (
            <span className="meta">
              {meal.again
                ? <span className="pill">Restje, even opwarmen</span>
                : <>
                    {(meal.time ?? r?.time_label) && <span><ClockIcon />{meal.time ?? r?.time_label}</span>}
                    {r?.kcal && <span><FlameIcon />~{r.kcal} kcal</span>}
                  </>}
            </span>
          )}
          {half && meal.again && <span className="small muted">Restje</span>}
        </span>
      </button>
      <span className="tag">{KIND[slot]}</span>
      {canSwap && (
        <span className="swap">
          <button className="icon-btn" aria-label={`${KIND[slot]} veranderen`}
            onClick={() => onSwap({ planId: d.plan_id, day: d.day, slot, title: meal.title, recipe: meal.recipe })}>
            <SwapIcon /><span>Verander</span>
          </button>
        </span>
      )}
    </article>
  )
}

/** A delivery in the menu: which days it buys for, and the way to its basket. */
function DeliveryCard({ d, store }: { d: Delivery; store: Household['store'] }) {
  const done = d.status === 'ordered'
  const days = d.covers_from && d.covers_to ? `${fmtShort(d.covers_from)} t/m ${fmtShort(d.covers_to)}` : null
  const t = store ? d.totals?.[store] : undefined
  const facts = t ? `${t.items} producten · ${euros(t.total)}` : null
  return (
    <a className={`card delivery-card ${done ? 'done' : ''}`} href={`#/shopping?d=${d.id}`}>
      <BagIcon active={!done} />
      <span className="grow">
        <b>{done ? 'Besteld' : 'Boodschappen'} · bezorging {fmtShort(d.delivers_on)}</b><br />
        <span className="small muted">{[days && `Voor ${days}`, facts].filter(Boolean).join(' · ')}</span>
      </span>
      {!done && <span className="btn small">{store === 'ah' || store === 'picnic' ? 'Bestellen' : 'Bekijken'}</span>}
    </a>
  )
}
