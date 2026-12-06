import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtLong } from '../lib/dates'
import { friendly } from '../lib/errors'
import { Photo, Sheet } from './ui'

type Alt = { slug: string; title: string; time_label: string | null; photo_path: string | null; kcal: number | null; protein_g: number | null }
export type SwapTarget = { planId: string; day: string; slot: 'breakfast' | 'lunch' | 'dinner'; title: string }

const SLOT: Record<SwapTarget['slot'], string> = { breakfast: 'ontbijt', lunch: 'lunch', dinner: 'avondeten' }
const FIRST = 8

/** Pick another dish for one meal. The options come from the recipe library: no AI involved. */
export default function SwapSheet({ target, onClose, onSwapped }: { target: SwapTarget; onClose: () => void; onSwapped: (title: string) => void }) {
  const [alts, setAlts] = useState<Alt[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    supabase.rpc('meal_alternatives', { p_plan: target.planId, p_day: target.day, p_slot: target.slot })
      .then(({ data, error }) => { if (error) setError(friendly(error)); else setAlts((data ?? []) as Alt[]) })
  }, [target])

  async function pick(a: Alt) {
    setBusy(a.slug); setError(null)
    const { error } = await supabase.rpc('swap_meal', { p_plan: target.planId, p_day: target.day, p_slot: target.slot, p_recipe: a.slug })
    setBusy(null)
    if (!error) { onSwapped(a.title); onClose(); return }
    setError(friendly(error, {
      already_ordered: 'De boodschappen voor deze dag zijn al besteld, dus veranderen kan niet meer.',
      day_passed: 'Deze dag is al voorbij.',
    }))
  }

  return (
    <Sheet label={`${SLOT[target.slot]} veranderen`} onClose={onClose}>
      <div className="body top">
        <div className="stack">
          <h2>Ander {SLOT[target.slot]} kiezen</h2>
          <p className="small muted">{fmtLong(target.day)} · nu: {target.title}. De planner past je boodschappen aan.</p>
        </div>
        {alts === null && !error && <div className="tiles">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skel" style={{ aspectRatio: '4 / 4' }} />)}</div>}
        {alts?.length === 0 && <p className="muted">Nog niets om uit te kiezen. Laat het de planner weten bij Wensen.</p>}
        <div className="tiles">
          {alts?.slice(0, all ? undefined : FIRST).map((a) => (
            <button key={a.slug} className="tile" disabled={!!busy} onClick={() => pick(a)}>
              <Photo path={a.photo_path} />
              <span className="t">{a.title}</span>
              <span className="m">{busy === a.slug ? 'Even veranderen…' : [a.time_label, a.kcal && `~${a.kcal} kcal`].filter(Boolean).join(' · ')}</span>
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
