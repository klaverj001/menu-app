import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtLong } from '../lib/dates'
import { friendly } from '../lib/errors'
import { Photo, Sheet } from './ui'

type Alt = { slug: string; title: string; time_label: string | null; photo_path: string | null; kcal: number | null; protein_g: number | null; tools: string[] | null; original: boolean | null; chosen: boolean | null }
export type SwapTarget = { planId: string; day: string; slot: 'breakfast' | 'lunch' | 'dinner'; title: string; recipe?: string }

const SLOT: Record<SwapTarget['slot'], string> = { breakfast: 'ontbijt', lunch: 'lunch', dinner: 'avondeten' }
// "het ontbijt/avondeten" but "de lunch": ander vs andere.
const OTHER: Record<SwapTarget['slot'], string> = { breakfast: 'Ander ontbijt', lunch: 'Andere lunch', dinner: 'Ander avondeten' }
const FIRST = 8
const TOOL: Record<string, string> = { oven: 'Oven', magnetron: 'Magnetron', pan: 'Pan', blender: 'Blender' }
/** How a dish is made, for the tile: "Oven · Pan", or "Geen koken". */
export const tools = (t: string[] | null) => (t?.length ? t.map((x) => TOOL[x] ?? x).join(' · ') : 'Geen koken')

/** Change a meal back or forward; used for picking and for undo. */
export async function swapMeal(target: SwapTarget, slug: string) {
  const { error } = await supabase.rpc('swap_meal', { p_plan: target.planId, p_day: target.day, p_slot: target.slot, p_recipe: slug })
  return error
}

/** Pick another dish for one meal. The options come from the recipe library: no AI involved. */
export default function SwapSheet({ target, onClose, onSwapped }: { target: SwapTarget; onClose: () => void; onSwapped: (title: string, undo?: () => void) => void }) {
  const [alts, setAlts] = useState<Alt[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    supabase.rpc('meal_alternatives', { p_plan: target.planId, p_day: target.day, p_slot: target.slot })
      .then(({ data, error }) => { if (error) setError(friendly(error)); else setAlts((data ?? []) as Alt[]) })
  }, [target])

  async function pick(a: Alt) {
    if (a.chosen) { onClose(); return }   // already on the menu: nothing to change
    setBusy(a.slug); setError(null)
    const error = await swapMeal(target, a.slug)
    setBusy(null)
    if (!error) {
      const back = target.recipe
      onSwapped(a.title, back ? () => { swapMeal(target, back) } : undefined)
      onClose(); return
    }
    setError(friendly(error, {
      already_ordered: 'De boodschappen voor deze dag zijn al besteld, dus veranderen kan niet meer.',
      day_passed: 'Deze dag is al voorbij.',
    }))
  }

  return (
    <Sheet label={`${SLOT[target.slot]} veranderen`} onClose={onClose}>
      <div className="body top">
        <div className="stack">
          <h2>{OTHER[target.slot]} kiezen</h2>
          <p className="small muted">{fmtLong(target.day)} · nu: {target.title}. De planner past je boodschappen aan.</p>
        </div>
        {alts === null && !error && <div className="tiles">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skel" style={{ aspectRatio: '4 / 4' }} />)}</div>}
        {alts?.length === 0 && <p className="muted">Nog niets om uit te kiezen. Laat het de planner weten bij Wensen.</p>}
        <div className="tiles">
          {alts?.slice(0, all ? undefined : FIRST).map((a) => (
            <button key={a.slug} className={`tile ${a.original ? 'original' : ''}`} disabled={!!busy} onClick={() => pick(a)}>
              <Photo path={a.photo_path} />
              {a.original && <span className="badge-orig">{a.chosen ? 'Origineel · staat op het menu' : 'Origineel'}</span>}
              <span className="t">{a.title}</span>
              <span className="m">{busy === a.slug ? 'Even veranderen…' : [a.time_label, a.kcal && `~${a.kcal} kcal`].filter(Boolean).join(' · ')}</span>
              <span className="tools">{tools(a.tools)}</span>
            </button>
          ))}
        </div>
        {!all && (alts?.length ?? 0) > FIRST && (
          <button className="btn secondary" onClick={() => setAll(true)}>Nog {alts!.length - FIRST} gerechten</button>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Sheet>
  )
}
