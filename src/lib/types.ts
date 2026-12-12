export type Household = {
  id: string
  name: string
  timezone: string
  deliveries: { days: string[]; window: string } | null
  picnic_linked: boolean
  /** Where the household shops; null = just the shopping list. */
  store: 'ah' | 'picnic' | null
  /** The household's own walking route through its store (section names, lib/aisles); null = the default. */
  aisle_order: string[] | null
  /** The shops the household visits, for comparing prices and offers (lib/compare); null = not chosen. */
  shops: string[] | null
}

export type Member = {
  household_id: string
  user_id: string
  role: 'owner' | 'member'
  display_name: string
}

export type Meal = { title: string; recipe?: string; time?: string; again?: boolean }

export type PlanDay = {
  plan_id: string
  day: string
  week_name: string | null
  theme: string | null
  breakfast: Meal | null
  lunch: Meal | null
  dinner: Meal | null
  away: boolean
  /** Guests for dinner that day: its groceries scale with them (set_day_guests). */
  guests: number
}

export type Plan = {
  id: string
  household_id: string
  period_label: string
  starts_on: string
  ends_on: string
  status: 'draft' | 'review' | 'active' | 'archived'
}

export type Recipe = {
  id: string
  household_id: string | null
  slug: string
  title: string
  time_label: string | null
  serves: string | null
  ingredients: string[]
  steps: string[]
  kcal: number | null
  protein_g: number | null
  photo_path: string | null
  meals?: string[]
}

export type ShoppingItem = {
  item: string; count: number; price_cents?: number; checked?: boolean
  alt?: string        // what to take when the store doesn't have it (the planner writes one per line)
  alt2?: string       // a second one, for when the first isn't there either
  missing?: boolean   // the store didn't have it: the alternative is what goes in the cart
  full?: number       // the count with everyone home; `count` is that minus the parts for days away
  supply?: string     // a household product (Voorraad) the app put here, not the planner
  extra_for?: string  // a one-off for that day ("Iets extra?": drinks and snacks for visitors)
  days?: Record<string, number>   // the part of full for each day's dinner, may be a fraction (a shared jar); away = off, rounded up
}

export type Delivery = {
  id: string
  household_id: string
  delivers_on: string
  covers_from: string | null
  covers_to: string | null
  slot_hint: string | null
  cutoff_at: string | null
  status: 'planned' | 'filled' | 'needs_order' | 'ordered' | 'fill_blocked' | 'skipped'
  item_count: number | null
  total_cents: number | null
  /** Per store: what the planner's basket for this delivery holds (items, total in cents). */
  totals: Partial<Record<'ah' | 'picnic', { items: number; total: number }>>
  shopping: ShoppingItem[]
}

export type Status = {
  household_id: string
  state: string
  headline: string
  detail: string
  delivery_id: string | null
  updated_at: string
}

export type Note = {
  id: string
  household_id: string
  author: string
  kind: 'note' | 'away' | 'swap' | 'redo' | 'wish' | 'no_receive' | 'missing' | 'home'
  from_date: string | null
  to_date: string | null
  body: string
  status: 'open' | 'done'
  reply: string | null
  created_at: string
}
