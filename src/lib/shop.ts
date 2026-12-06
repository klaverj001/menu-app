// Winkelen: our own copy of the store's range (kept fresh by the catalog-sync function) and our own
// basket per household. Bestellen hands the basket to AH with AH's public "add to basket" link, so it lands
// in whatever AH account the person is logged in with. We never see an AH login; ordering happens at AH.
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

/** AH's public link that puts these products in the AH basket of whoever opens it. */
export function ahBasketLink(lines: BasketLine[]) {
  return 'https://www.ah.nl/mijnlijst/add-multiple?' + lines.map((l) => `p=${encodeURIComponent(l.product.id)}:${l.count}`).join('&')
}

/** AH's own pages for the first time: logging in (with "make an account" on it) and the AH app. */
export const AH_LOGIN = 'https://www.ah.nl/login'
export const AH_APP = 'https://www.ah.nl/informatie/app'

/** Remembered per phone: this person has an AH account and is logged in there. */
const READY_KEY = 'ah-ready'
export const ahReady = () => localStorage.getItem(READY_KEY) === '1'
export const setAhReady = (on: boolean) => { if (on) localStorage.setItem(READY_KEY, '1'); else localStorage.removeItem(READY_KEY) }

/** Empties our basket once it is in the AH basket. */
export async function clearBasket(householdId: string) {
  const { error } = await supabase.from('basket_items').delete().eq('household_id', householdId).eq('store', STORE)
  if (error) throw error
}
