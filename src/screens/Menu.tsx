import { useMemo, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Meal, PlanDay } from '../lib/types'
import { fmtDayMonth, fmtShort, fmtWeekday, todayISO } from '../lib/dates'
import { photoUrl, supabase } from '../lib/supabase'
import StatusBanner from '../components/StatusBanner'
import RecipeSheet from '../components/RecipeSheet'
import InstallHint from '../components/InstallHint'
import SwapSheet, { type SwapTarget } from '../components/SwapSheet'

export default function MenuScreen({ data }: { data: HouseholdData }) {
  const [open, setOpen] = useState<Meal | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [swap, setSwap] = useState<SwapTarget | null>(null)
  const today = todayISO()

  const weeks = useMemo(() => {
    const out: { name: string; theme: string | null; days: PlanDay[] }[] = []
    for (const d of data.days) {
      if (!showPast && d.day < today) continue
      const name = d.week_name ?? ''
      const last = out[out.length - 1]
      if (last && last.name === name) last.days.push(d)
      else out.push({ name, theme: d.theme, days: [d] })
    }
    return out
  }, [data.days, showPast, today])

  const awayNotes = data.notes.filter((n) => n.kind === 'away' && n.status === 'open')
  const isAwayOpen = (day: string) => awayNotes.some((n) => n.from_date && n.from_date <= day && (n.to_date ?? n.from_date) >= day)

  async function notHome(day: string) {
    if (!confirm(`Not eating at home on ${fmtWeekday(day)} ${fmtDayMonth(day)}? Claude takes that day's dinner off the list.`)) return
    await supabase.from('notes').insert({ household_id: data.household.id, kind: 'away', from_date: day, to_date: day, body: 'Not home for dinner' })
  }

  const plan = data.plans.find((p) => p.starts_on <= today && p.ends_on >= today) ?? data.plans[0]
  return (
    <>
      <header className="topbar">
        <h1>{data.household.name}</h1>
        {plan && <span className="sub">{plan.period_label}</span>}
      </header>
      <StatusBanner data={data} />
      <InstallHint />
      {weeks.length === 0 && (
        <div className="card">
          <h2>No menu yet</h2>
          <p className="muted">Claude plans your menu once your profile is filled in (Home tab). New menus arrive around the 15th of the month.</p>
        </div>
      )}
      {data.days.some((d) => d.day < today) && (
        <button className="btn ghost small" style={{ justifySelf: 'start' }} onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Hide past days' : 'Show past days'}
        </button>
      )}
      {weeks.map((w) => (
        <section key={w.name + w.days[0].day} className="stack">
          <div className="week-title"><h2>{w.name}</h2>{w.theme && <span className="theme">{w.theme}</span>}</div>
          {w.days.map((d) => {
            const away = d.away || isAwayOpen(d.day)
            return (
              <article key={d.day} className={`day ${d.day === today ? 'today' : ''} ${d.day < today ? 'past' : ''}`}>
                <div className="day-head">
                  <span className="date">{d.day === today ? 'Today' : fmtShort(d.day)}</span>
                  {away ? <span className="badge accent">Not home</span>
                    : d.day >= today && <button className="btn ghost small" onClick={() => notHome(d.day)}>Not home?</button>}
                </div>
                {([['Breakfast', d.breakfast], ['Lunch', d.lunch], ['Dinner', d.dinner]] as const).map(([kind, meal]) =>
                  meal && !(away && kind === 'Dinner') ? (
                    <div key={kind} className={`meal-row ${kind.toLowerCase()}`}>
                      <button className={`meal ${kind.toLowerCase()}`} onClick={() => setOpen(meal)}>
                        <MealPhoto path={meal.recipe ? data.recipes.get(meal.recipe)?.photo_path : null} />
                        <span>
                          <span className="kind">{kind}</span><br />
                          <span className="title">{meal.title}</span><br />
                          <span className="meta">{meal.again ? 'Leftovers, heat up' : meal.time ?? ''}</span>
                        </span>
                      </button>
                      {d.day >= today && !meal.again && (
                        <button className="btn ghost small swap-btn" aria-label={`Swap ${kind.toLowerCase()}`}
                          onClick={() => setSwap({ planId: d.plan_id, day: d.day, slot: kind.toLowerCase() as SwapTarget['slot'], title: meal.title })}>
                          Swap
                        </button>
                      )}
                    </div>
                  ) : null,
                )}
              </article>
            )
          })}
        </section>
      ))}
      {swap && <SwapSheet target={swap} onClose={() => setSwap(null)} onSwapped={() => {}} />}
      {open && <RecipeSheet meal={open} recipe={open.recipe ? data.recipes.get(open.recipe) : undefined} onClose={() => setOpen(null)} />}
    </>
  )
}

function MealPhoto({ path }: { path?: string | null }) {
  const url = photoUrl(path)
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="ph" />
}
