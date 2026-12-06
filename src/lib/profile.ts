// The household profile: what the wizard asks, and what the planner on Jimmy's PC reads.
// Stored in profiles.answers (jsonb). Old free-text fields stay readable.

export type Person = {
  name: string
  email?: string          // other people: they get an invite to the household
  me?: boolean            // the person filling in the wizard
  age?: number
  height_cm?: number
  weight_kg?: number
  activity?: string
  goal?: string
  goal_kg?: number
}

export type Taste = 'like' | 'dislike'

export type Answers = {
  people: Person[]
  cook_minutes?: number
  appliances?: string[]
  cutting?: string
  breakfast_styles?: string[]
  lunch_styles?: string[]
  dinner_styles?: string[]
  tastes?: Record<string, Taste>      // recipe slug -> like / dislike (photo picker)
  likes?: string
  dislikes?: string
  avoid?: string[]
  allergies?: string
  diet_tags?: string[]
  diet?: string
  picnic?: boolean
  delivery_days?: string[]
  delivery_window?: string
  budget_week?: number
  breakfast?: string
  lunch?: string
  extra?: string
  completed_at?: string
}

export type PlannerQuestion = { q: string; a?: string }

export const ACTIVITY = ['Mostly sitting', 'On my feet', 'Sport 1–2× a week', 'Sport 3–5× a week', 'Very active']
export const GOALS = ['Stay the same', 'Lose weight', 'Gain muscle', 'Eat healthier']
export const COOK_MINUTES = [10, 20, 30, 45]
export const APPLIANCES = ['Oven', 'Microwave', 'Frying pan', 'Pot / hob', 'Air fryer', 'Slow cooker']
export const CUTTING = ['As little as possible', 'Some is fine', 'We like cooking']
export const BREAKFAST = ['Quark or yoghurt', 'Muesli or granola', 'Oats / porridge', 'Bread', 'Eggs', 'Fruit', 'Smoothie', 'Skip breakfast']
export const LUNCH = ['At work: grab & go', 'Ready salads', 'Sandwiches or rolls', 'Soup', 'Leftovers', 'Warm lunch at home', 'Wraps']
export const DINNER = ['Oven tray bakes', 'Curries', 'Pasta', 'Rice dishes', 'Soups & stews', 'Salads', 'Ready meals are fine',
  'Dutch classics', 'Mexican', 'Asian', 'Italian', 'Mediterranean', 'Vegetarian nights']
export const AVOID = ['Gluten', 'Lactose', 'Nuts', 'Peanuts', 'Fish', 'Shellfish', 'Egg', 'Pork', 'Beef', 'Spicy food', 'Mushrooms']
export const DIET = ['More protein', 'Fewer carbs', 'Lose weight', 'Vegetarian', 'Vegan', 'Halal', 'Low salt', 'No preference']
export const DAYS: [string, string][] = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']]
export const WINDOWS: [string, string][] = [['early_morning', 'Early morning'], ['late_morning', 'Late morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening']]

export function summary(a: Answers): string {
  const parts: string[] = []
  if (a.people.length) parts.push(a.people.map((p) => p.name).filter(Boolean).join(', '))
  if (a.cook_minutes) parts.push(`dinner in ~${a.cook_minutes} min`)
  if (a.diet_tags?.length) parts.push(a.diet_tags.join(', ').toLowerCase())
  else if (a.diet) parts.push(a.diet.toLowerCase())
  return parts.join(' · ')
}
