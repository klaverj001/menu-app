import { useEffect, useState } from 'react'
import { photoUrl, supabase } from '../lib/supabase'
import { fmtShort } from '../lib/dates'

type Alt = { slug: string; title: string; time_label: string | null; photo_path: string | null; kcal: number | null; protein_g: number | null }
export type SwapTarget = { planId: string; day: string; slot: 'breakfast' | 'lunch' | 'dinner'; title: string }

const SLOT: Record<SwapTarget['slot'], string> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner' }

/** Pick another dish for one meal. Alternatives come from the database: no AI involved. */
export default function SwapSheet({ target, onClose, onSwapped }: { target: SwapTarget; onClose: () => void; onSwapped: () => void }) {
  const [alts, setAlts] = useState<Alt[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    supabase.rpc('meal_alternatives', { p_plan: target.planId, p_day: target.day, p_slot: target.slot })
      .then(({ data, error }) => { if (error) setError(error.message); else setAlts((data ?? []) as Alt[]) })
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [target, onClose])

  async function pick(slug: string) {
    setBusy(slug); setError(null)
    const { error } = await supabase.rpc('swap_meal', { p_plan: target.planId, p_day: target.day, p_slot: target.slot, p_recipe: slug })
    setBusy(null)
    if (!error) { onSwapped(); onClose(); return }
    setError(/already_ordered/.test(error.message)
      ? 'The groceries for this day are already ordered, so this one can’t be swapped any more.'
      : /day_passed/.test(error.message) ? 'This day is already over.' : error.message)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Swap dish">
        <div className="body">
          <div className="spread">
            <h2>Swap {SLOT[target.slot]}, {fmtShort(target.day)}</h2>
            <button className="btn ghost small" onClick={onClose}>Close</button>
          </div>
          <p className="small muted">Now: {target.title}. Pick something else; the planner updates your groceries.</p>
          {alts === null && !error && <p className="muted">One moment…</p>}
          {alts?.length === 0 && <p className="muted">No other dishes to pick from yet. Leave a note and the planner finds one.</p>}
          <div className="swap-grid">
            {alts?.slice(0, all ? undefined : 6).map((a) => {
              const img = photoUrl(a.photo_path)
              return (
                <button key={a.slug} className="swap-card" disabled={!!busy} onClick={() => pick(a.slug)}>
                  {img ? <img src={img} alt="" loading="lazy" /> : <span className="ph" />}
                  <span className="t">{a.title}</span>
                  <span className="m">{busy === a.slug ? 'Swapping…' : a.time_label ?? ''}</span>
                </button>
              )
            })}
          </div>
          {!all && (alts?.length ?? 0) > 6 && (
            <button className="btn secondary" onClick={() => setAll(true)}>Show {alts!.length - 6} more</button>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    </div>
  )
}
