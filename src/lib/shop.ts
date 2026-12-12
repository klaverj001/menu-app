// One basket per delivery and store, filled by the planner (delivery_items) from our copy of the store's
// range (products). Albert Heijn: Bestellen hands the basket to AH with AH's public "add to basket" link, so
// it lands in whatever AH account the person is logged in with; we never see an AH login. Picnic: Bestellen
// puts it in the linked Picnic account's cart through the picnic function (src/lib/picnic.ts).
// Choosing a slot and ordering always happen in the store's own app.
import { supabase } from './supabase'
import { lineTotal, unitPrice, type Offer } from './deals'

export type Store = 'ah' | 'picnic'
export const STORE_NAME: Record<Store, string> = { ah: 'Albert Heijn', picnic: 'Picnic' }

export type StoreProduct = {
  store: string; id: string; name: string; brand: string | null; unit: string | null
  price_cents: number | null; was_cents: number | null; bonus: string | null; bonus_until: string | null; unit_price: string | null
  image: string | null; category: string | null; subcategory: string | null; nutriscore: string | null
  offer: Offer | null
}
/** One line of a delivery's basket. count 0 = taken off the list (it can be put back). */
export type DeliveryLine = { product: StoreProduct; count: number; planned: number; for_item: string | null; supply_id: string | null }

export async function loadDeliveryItems(deliveryId: string, store: Store): Promise<DeliveryLine[]> {
  const { data, error } = await supabase.from('delivery_items').select('count, planned, for_item, supply_id, product:products(*)')
    .eq('delivery_id', deliveryId).eq('store', store)
  if (error) throw error
  return (data as unknown as DeliveryLine[]).filter((l) => l.product)
    .sort((a, b) => (a.product.category ?? '').localeCompare(b.product.category ?? '', 'nl') || a.product.name.localeCompare(b.product.name, 'nl'))
}

/** How many of a product to order; 0 takes it off the list. */
export async function setItemCount(deliveryId: string, store: Store, productId: string, count: number) {
  const { error } = await supabase.from('delivery_items').update({ count }).eq('delivery_id', deliveryId).eq('store', store).eq('product_id', productId)
  if (error) throw error
}

/** The household's store (owner only, by RLS). The planner keeps a basket ready for both, so switching is instant. */
export async function setStore(householdId: string, store: Store | null) {
  const { error } = await supabase.from('households').update({ store }).eq('id', householdId)
  if (error) throw error
}

/** After ordering at the store (or undoing that). */
export async function markOrdered(deliveryId: string, ordered = true) {
  const { error } = await supabase.rpc('set_delivery_ordered', { p_delivery: deliveryId, p_ordered: ordered })
  if (error) throw error
}

/** "Zelf naar de winkel": tick one product off the shopping list (or back on). */
export async function setChecked(deliveryId: string, item: string, checked: boolean) {
  const { error } = await supabase.rpc('set_shopping_checked', { p_delivery: deliveryId, p_item: item, p_checked: checked })
  if (error) throw error
}

export async function setMissing(deliveryId: string, item: string, missing: boolean) {
  const { error } = await supabase.rpc('set_shopping_missing', { p_delivery: deliveryId, p_item: item, p_missing: missing })
  if (error) throw error
}

/** The first alternative isn't there either: the second one becomes the one to take. */
export async function useSecondAlt(deliveryId: string, item: string) {
  const { error } = await supabase.rpc('use_second_alt', { p_delivery: deliveryId, p_item: item })
  if (error) throw error
}

/** The store has neither the product nor its alternative: the planner picks something else (a 'missing' note;
 *  it writes the new alternative on the line, replies and sends a notification, usually within a few minutes). */
export async function askAlternative(householdId: string, day: string, item: string) {
  const { error } = await supabase.from('notes').insert({ household_id: householdId, kind: 'missing', from_date: day, to_date: day, body: item })
  if (error) throw error
}

/** The list as plain text, one product per line ("2× Halfvolle melk"): pasting it into Reminders on the iPhone
 *  gives one item per line. Only what isn't ticked off yet. */
export function listText(items: { item: string; count: number; checked?: boolean; missing?: boolean; alt?: string }[]) {
  const name = (i: { item: string; missing?: boolean; alt?: string }) => (i.missing && i.alt ? i.alt : i.item)
  return items.filter((i) => !i.checked).map((i) => (i.count > 1 ? `${i.count}× ${name(i)}` : name(i))).join('\n')
}

/** The Bonus offer if it still counts on that day (after its last day the normal price applies again). */
export function activeDeal(p: StoreProduct, today: string) {
  return p.bonus && (!p.bonus_until || p.bonus_until >= today) ? { text: p.bonus, was: p.was_cents } : null
}
/** What one costs on that day. */
export const priceToday = (p: StoreProduct, day: string) => unitPrice(p, day)

/** All lines on that day, multi-buy deals counted per whole group. */
export const basketTotal = (lines: DeliveryLine[], day: string) => lines.reduce((s, l) => s + lineTotal(l.product, l.count, day), 0)
export const basketCount = (lines: DeliveryLine[]) => lines.reduce((s, l) => s + l.count, 0)

/** AH's public link that ADDS these amounts to the AH basket of whoever opens it (it can't set or read amounts). */
export function ahBasketLink(add: { id: string; count: number }[]) {
  return 'https://www.ah.nl/mijnlijst/add-multiple?' + add.map((a) => `p=${encodeURIComponent(a.id)}:${a.count}`).join('&')
}

/** What this phone put in its AH basket through the app and hasn't ordered yet (product id -> count and name).
 *  We can't see the AH basket itself, so this is how a later Bestellen knows what is already there and what has to
 *  come out: after a smaller list ("Ander menu", a swap, a delivery that moved) or a product taken off. Kept per
 *  phone and household, not per delivery (one AH basket per account; a moved delivery is a new one). Each person
 *  orders from their own AH account. Cleared when the order is placed. */
type AhSent = Record<string, { n: number; name: string }>
const sentKey = (householdId: string) => `ah-basket-${householdId}`
export function ahAlreadySent(householdId: string): AhSent {
  try { return JSON.parse(localStorage.getItem(sentKey(householdId)) ?? '{}') } catch { return {} }
}
/** The amounts to add to the AH basket: what is on the list minus what is already there (all = the whole list). */
export function ahStillToAdd(householdId: string, lines: DeliveryLine[], all = false) {
  const sent = all ? {} : ahAlreadySent(householdId)
  return lines.map((l) => ({ id: l.product.id, count: l.count - (sent[l.product.id]?.n ?? 0) })).filter((a) => a.count > 0)
}
/** What the app put in the AH basket earlier that this list no longer needs: to take out in the AH app. */
export function ahTooMuch(householdId: string, lines: DeliveryLine[]) {
  return Object.entries(ahAlreadySent(householdId))
    .map(([id, s]) => ({ ...s, extra: s.n - (lines.find((l) => l.product.id === id)?.count ?? 0) }))
    .filter((s) => s.extra > 0).map((s) => `${s.extra}× ${s.name}`)
}
/** After Bestellen: the AH basket now holds the list as it is (or nothing arrived / it was ordered: null). */
export function setAhSent(householdId: string, lines: DeliveryLine[] | null) {
  if (!lines) { localStorage.removeItem(sentKey(householdId)); return }
  localStorage.setItem(sentKey(householdId), JSON.stringify(Object.fromEntries(lines.filter((l) => l.count > 0)
    .map((l) => [l.product.id, { n: l.count, name: l.product.name }]))))
}

/** AH's own pages for the first time: logging in (with "make an account" on it) and the AH app. */
export const AH_LOGIN = 'https://www.ah.nl/login'
/** The AH basket itself, without adding anything. */
export const AH_BASKET = 'https://www.ah.nl/mijnlijst'
export const AH_APP = 'https://www.ah.nl/informatie/app'

/** Remembered per phone: this person has an AH account and is logged in there. */
const READY_KEY = 'ah-ready'
export const ahReady = () => localStorage.getItem(READY_KEY) === '1'
export const setAhReady = (on: boolean) => { if (on) localStorage.setItem(READY_KEY, '1'); else localStorage.removeItem(READY_KEY) }

/** AH's own search, for a list line the planner found no product for. */
export const ahSearch = (q: string) => `https://www.ah.nl/zoeken?query=${encodeURIComponent(q)}`
