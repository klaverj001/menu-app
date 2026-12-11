// The household profile: what the wizard asks, and what the planner on Jimmy's PC reads.
// Stored in profiles.answers (jsonb). Stored values stay in English (the planner reads them);
// only the labels on screen are Dutch.

export type Taste = 'like' | 'dislike'

/** One person's own part of the profile: each member fills it in on their own phone (person_answers, written
 *  only by that person). The owner fills the same fields in for people without an account (Answers.people). */
export type PersonAnswers = {
  age?: number
  height_cm?: number
  weight_kg?: number
  activity?: string
  goal?: string
  goal_kg?: number
  diet_tags?: string[]
  diet?: string
  avoid?: string[]
  allergies?: string
  meals?: Meal[]                    // what the planner arranges for this person; missing = breakfast, lunch and dinner
  breakfast_styles?: string[]
  lunch_styles?: string[]
  tastes?: Record<string, Taste>   // the photo picker: recipe slug -> like / dislike
  likes?: string
  dislikes?: string
  extra?: string                   // anything else the planner should know about this person
}

/** Where a household's profile stands (RPC profile_progress): who is done, who we still wait for. */
export type Progress = {
  household_done: boolean
  start_now: boolean
  ready: boolean
  changed_at?: string | null   // last saved change to the profile or anyone's finished part
  people: { name: string; user_id: string | null; role: 'owner' | 'member'; done: boolean; invited: boolean }[]
}

/** Someone without an account of their own (a child, or a partner who doesn't use the app): the owner answers for them.
 *  With an email address they get an invite instead, and answer for themselves. */
export type Person = PersonAnswers & { name: string; email?: string }

/** The household part, filled in once by the owner. Older households also kept personal fields here (diet_tags,
 *  avoid, tastes, ...): the planner still reads those. */
export type Answers = {
  people: Person[]                    // people without an account of their own
  start_now?: string                  // the owner chose to start the first menu without waiting for everyone
  cook_minutes?: number
  appliances?: string[]
  cutting?: string
  breakfast_styles?: string[]
  lunch_styles?: string[]
  dinner_styles?: string[]
  tastes?: Record<string, Taste>      // older, shared picks (before tastes were per person)
  likes?: string
  dislikes?: string
  avoid?: string[]
  allergies?: string
  diet_tags?: string[]
  diet?: string
  store?: Shop                        // where they shop; the owner's pick is also households.store
  picnic?: boolean                    // older answers (before Albert Heijn): true = Picnic
  delivery_days?: string[]
  delivery_window?: string
  budget_week?: number
  breakfast?: string
  lunch?: string
  extra?: string
  diet_mode?: boolean                 // weight-loss mode: more protein, fewer carbs, lighter portions
  completed_at?: string
}

export type PlannerQuestion = { q: string; a?: string }

/** [stored value, Dutch label] */
export type Option = readonly [string, string]

export const ACTIVITY: Option[] = [['Mostly sitting', 'Vooral zittend'], ['On my feet', 'Veel op de been'], ['Sport 1–2× a week', '1–2× per week sporten'],
  ['Sport 3–5× a week', '3–5× per week sporten'], ['Very active', 'Heel actief']]
export const GOALS: Option[] = [['Stay the same', 'Gewicht houden'], ['Lose weight', 'Afvallen'], ['Gain muscle', 'Spieren opbouwen'], ['Eat healthier', 'Gezonder eten']]
export const COOK_MINUTES: Option[] = [['10', '10 min'], ['20', '20 min'], ['30', '30 min'], ['45', '45+ min']]
export const APPLIANCES: Option[] = [['Oven', 'Oven'], ['Microwave', 'Magnetron'], ['Frying pan', 'Koekenpan'], ['Pot / hob', 'Kookplaat'], ['Air fryer', 'Airfryer'], ['Slow cooker', 'Slowcooker']]
export const CUTTING: Option[] = [['As little as possible', 'Zo min mogelijk'], ['Some is fine', 'Een beetje is prima'], ['We like cooking', 'We koken graag']]
/** Which meals the planner arranges (and buys groceries for), per person. Fruit = fruit for in between. */
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'fruit'
export const MEALS: Option[] = [['breakfast', 'Ontbijt'], ['lunch', 'Lunch'], ['dinner', 'Avondeten'], ['fruit', 'Fruit tussendoor']]
export const DEFAULT_MEALS: Meal[] = ['breakfast', 'lunch', 'dinner']
export const BREAKFAST: Option[] = [['Quark or yoghurt', 'Kwark of yoghurt'], ['Muesli or granola', 'Muesli of granola'], ['Oats / porridge', 'Havermout'], ['Bread', 'Brood'],
  ['Eggs', 'Eieren'], ['Fruit', 'Fruit'], ['Smoothie', 'Smoothie'], ['Skip breakfast', 'Geen ontbijt']]
export const LUNCH: Option[] = [['At work: grab & go', 'Iets meenemen naar werk'], ['Ready salads', 'Kant-en-klare salade'], ['Sandwiches or rolls', 'Broodjes'], ['Soup', 'Soep'],
  ['Leftovers', 'Restjes'], ['Warm lunch at home', 'Warme lunch thuis'], ['Wraps', 'Wraps']]
export const DINNER: Option[] = [['Oven tray bakes', 'Ovenschotels'], ['Curries', "Curry's"], ['Pasta', 'Pasta'], ['Rice dishes', 'Rijst'], ['Soups & stews', 'Soep & stoof'],
  ['Salads', 'Salades'], ['Ready meals are fine', 'Kant-en-klaar mag'], ['Dutch classics', 'Hollandse pot'], ['Mexican', 'Mexicaans'], ['Asian', 'Aziatisch'],
  ['Italian', 'Italiaans'], ['Mediterranean', 'Mediterraans'], ['Vegetarian nights', 'Vegetarisch']]
export const AVOID: Option[] = [['Gluten', 'Gluten'], ['Lactose', 'Lactose'], ['Nuts', 'Noten'], ['Peanuts', "Pinda's"], ['Fish', 'Vis'], ['Shellfish', 'Schaaldieren'],
  ['Egg', 'Ei'], ['Pork', 'Varkensvlees'], ['Beef', 'Rundvlees'], ['Spicy food', 'Pittig'], ['Mushrooms', 'Champignons']]
export const DIET: Option[] = [['More protein', 'Meer eiwit'], ['Fewer carbs', 'Minder koolhydraten'], ['Lose weight', 'Afvallen'], ['Vegetarian', 'Vegetarisch'],
  ['Vegan', 'Veganistisch'], ['Halal', 'Halal'], ['Low salt', 'Weinig zout'], ['No preference', 'Geen voorkeur']]
export const DAYS: Option[] = [['mon', 'ma'], ['tue', 'di'], ['wed', 'wo'], ['thu', 'do'], ['fri', 'vr'], ['sat', 'za'], ['sun', 'zo']]
/** Where a household shops. 'self' = no delivery store, just the list (households.store null). */
export type Shop = 'ah' | 'picnic' | 'self'
export const SHOPS: Option[] = [['ah', 'Albert Heijn'], ['picnic', 'Picnic'], ['self', 'Zelf naar de winkel']]

export const WINDOWS: Option[] = [['early_morning', 'Vroeg in de ochtend'], ['late_morning', 'Eind van de ochtend'], ['afternoon', 'Middag'], ['evening', 'Avond']]

/** Dutch label for a stored value (falls back to the value itself). */
export function label(options: Option[], value: string | undefined): string {
  return options.find(([v]) => v === value)?.[1] ?? value ?? ''
}
export const labels = (options: Option[], values: string[] | undefined) => (values ?? []).map((v) => label(options, v))

export function summary(a: Answers): string {
  const parts: string[] = []
  if (a.people.length) parts.push(a.people.map((p) => p.name).filter(Boolean).join(', '))
  if (a.cook_minutes) parts.push(`avondeten in ~${a.cook_minutes} min`)
  if (a.diet_tags?.length) parts.push(labels(DIET, a.diet_tags).join(', ').toLowerCase())
  else if (a.diet) parts.push(a.diet.toLowerCase())
  return parts.join(' · ')
}
