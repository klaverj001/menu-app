// Winkelen: our own copy of the store's range (kept fresh by the catalog-sync function) and our own
// basket per household. Only the `ah` function talks to the store: linking an account and "Bestellen",
// which puts the basket on the household's AH list. Ordering itself happens in the AH app.
import { supabase } from './supabase'

export const STORE = 'ah'
export const STORE_NAME = 'Albert Heijn'

export type StoreProduct = {
  store: string; id: string; name: string; brand: string | null; unit: string | null
  price_cents: number | null; was_cents: number | null; bonus: string | null; bonus_until: string | null; unit_price: string | null
  image: string | null; category: string | null; subcategory: string | null; nutriscore: string | null
}
export type BasketLine = { product: StoreProduct; count: number; source: 'app' | 'planner' }
export type Aisle = { name: string; n: number; shelves: { name: string; n: number }[] }

/** Words in any order, or one aisle (optionally one shelf of it). */
export async function searchProducts(q: string, category?: string, shelf?: string): Promise<StoreProduct[]> {
  const { data, error } = await supabase.rpc('search_products', { p_store: STORE, p_q: q || null, p_category: category ?? null, p_sub: shelf ?? null })
  if (error) throw error
  return data as StoreProduct[]
}

let aislesCache: Aisle[] | null = null
/** The store's aisles with their shelves, biggest first. Cached for the session: it changes once a week. */
export async function loadAisles(): Promise<Aisle[]> {
  if (aislesCache) return aislesCache
  const { data, error } = await supabase.rpc('product_aisles', { p_store: STORE })
  if (error) throw error
  const map = new Map<string, Aisle>()
  for (const r of data as { category: string; subcategory: string | null; n: number }[]) {
    const a = map.get(r.category) ?? { name: r.category, n: 0, shelves: [] }
    a.n += Number(r.n)
    if (r.subcategory) a.shelves.push({ name: r.subcategory, n: Number(r.n) })
    map.set(r.category, a)
  }
  aislesCache = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  return aislesCache
}

export async function loadBasket(householdId: string): Promise<BasketLine[]> {
  const { data, error } = await supabase.from('basket_items').select('count, source, product:products(*)')
    .eq('household_id', householdId).eq('store', STORE).order('updated_at')
  if (error) throw error
  return (data as unknown as BasketLine[]).filter((l) => l.product)
}

/** Sets how many of a product are in the basket; 0 takes it out. */
export async function setCount(householdId: string, productId: string, count: number) {
  const q = count > 0
    ? supabase.from('basket_items').upsert({ household_id: householdId, store: STORE, product_id: productId, count: Math.min(count, 50), source: 'app', updated_at: new Date().toISOString() })
    : supabase.from('basket_items').delete().eq('household_id', householdId).eq('store', STORE).eq('product_id', productId)
  const { error } = await q
  if (error) throw error
}

/** The Bonus offer if it still counts today (after its last day the normal price applies again). */
export function activeDeal(p: StoreProduct, today: string) {
  return p.bonus && (!p.bonus_until || p.bonus_until >= today) ? { text: p.bonus, was: p.was_cents } : null
}
/** What one costs today. */
export const priceToday = (p: StoreProduct, today: string) => (p.was_cents != null && !activeDeal(p, today) ? p.was_cents : p.price_cents) ?? 0

export const basketTotal = (lines: BasketLine[], today: string) => lines.reduce((s, l) => s + priceToday(l.product, today) * l.count, 0)
export const basketCount = (lines: BasketLine[]) => lines.reduce((s, l) => s + l.count, 0)

/** The household's AH account link, through the `ah` edge function (the AH key stays on the server). */
async function ahCall<T>(householdId: string, action: 'start' | 'unlink' | 'send'): Promise<T> {
  const { data, error } = await supabase.functions.invoke('ah', { body: { household_id: householdId, action } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const code = ctx ? await ctx.json().then((b) => b?.error).catch(() => null) : null
    throw new Error(code ?? error.message)
  }
  return data as T
}

export const ah = {
  /** Opens AH's own login page through our relay; it comes back to Huishouden with ?ah=ok or ?ah=fout. */
  link: async (hh: string) => { location.href = (await ahCall<{ url: string }>(hh, 'start')).url },
  unlink: (hh: string) => ahCall(hh, 'unlink'),
  send: (hh: string) => ahCall<{ sent: number }>(hh, 'send'),
}

/** Where the list is waiting; on a phone with the AH app this opens the app. */
export const AH_LIST = 'https://www.ah.nl/mijnlijst'

export const AH_ERRORS = {
  ah_not_linked: 'Albert Heijn is nog niet gekoppeld. Koppel het onder Huishouden.',
  ah_login_expired: 'De koppeling met Albert Heijn is verlopen. Koppel opnieuw onder Huishouden.',
  ah_error: 'Albert Heijn reageert even niet. Probeer het straks opnieuw.',
}
