import type { Meal, Recipe } from '../lib/types'
import { photoUrl } from '../lib/supabase'
import { ClockIcon, FlameIcon, PeopleSmallIcon } from './Icons'
import { Sheet } from './ui'

export default function RecipeSheet({ meal, recipe, onClose }: { meal: Meal; recipe?: Recipe; onClose: () => void }) {
  const img = photoUrl(recipe?.photo_path)
  const time = meal.time ?? recipe?.time_label
  return (
    <Sheet label={meal.title} onClose={onClose}>
      {img && <img className="hero" src={img} alt="" />}
      <div className={`body ${img ? '' : 'top'}`}>
        <h2>{recipe?.title ?? meal.title}</h2>
        {recipe?.title && recipe.title !== meal.title && <p className="muted">{meal.title}</p>}
        <div className="meta-pills">
          {time && <span className="pill neutral"><ClockIcon />{time}</span>}
          {recipe?.serves && <span className="pill neutral"><PeopleSmallIcon />{recipe.serves}</span>}
          {recipe?.kcal && <span className="pill neutral"><FlameIcon />~{recipe.kcal} kcal</span>}
          {recipe?.protein_g && <span className="pill neutral">{recipe.protein_g} g eiwit</span>}
        </div>
        {meal.again && <p className="pill" style={{ justifySelf: 'start' }}>Restje van gisteren: even opwarmen</p>}
        {recipe?.ingredients?.length ? (
          <section className="stack"><h3>Wat je nodig hebt</h3><ul className="need">{recipe.ingredients.map((x, i) => <li key={i}>{x}</li>)}</ul></section>
        ) : null}
        {recipe?.steps?.length ? (
          <section className="stack"><h3>Zo maak je het</h3><ol className="steps">{recipe.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></section>
        ) : null}
        {!recipe && <p className="muted">Hier hoef je niets voor te koken.</p>}
      </div>
    </Sheet>
  )
}
