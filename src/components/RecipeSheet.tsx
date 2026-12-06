import { useEffect } from 'react'
import type { Meal, Recipe } from '../lib/types'
import { photoUrl } from '../lib/supabase'

export default function RecipeSheet({ meal, recipe, onClose }: { meal: Meal; recipe?: Recipe; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])

  const img = photoUrl(recipe?.photo_path)
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={meal.title}>
        {img && <img className="hero" src={img} alt="" />}
        <div className="body">
          <div className="spread">
            <h2>{recipe?.title ?? meal.title}</h2>
            <button className="btn ghost small" onClick={onClose}>Close</button>
          </div>
          {recipe?.title && recipe.title !== meal.title && <p className="muted">{meal.title}</p>}
          <div className="row small muted">
            {(meal.time ?? recipe?.time_label) && <span>⏱ {meal.time ?? recipe?.time_label}</span>}
            {recipe?.serves && <span>· {recipe.serves}</span>}
            {recipe?.kcal && <span>· ~{recipe.kcal} kcal</span>}
            {recipe?.protein_g && <span>· {recipe.protein_g} g protein</span>}
          </div>
          {meal.again && <p className="badge" style={{ justifySelf: 'start' }}>Leftovers from yesterday: just heat up</p>}
          {recipe?.ingredients?.length ? (
            <div className="stack"><h3>You need</h3><ul>{recipe.ingredients.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          ) : null}
          {recipe?.steps?.length ? (
            <div className="stack"><h3>Steps</h3><ol>{recipe.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
          ) : null}
          {!recipe && <p className="muted">No recipe needed.</p>}
        </div>
      </div>
    </div>
  )
}
