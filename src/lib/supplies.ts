// Huishouden & drogisterij ("Voorraad"): what a household uses that isn't a meal. Each product has a rhythm; the
// database puts it on the right delivery when it is due (sync_supplies), "Op!" makes it due now, and ordering that
// delivery starts its next round. No planner involved.
import { supabase } from './supabase'
import { addDays, todayISO } from './dates'

export const KINDS = ['Wassen', 'Afwas', 'Schoonmaak', 'Badkamer', 'Papier', 'Koffie en thee', 'Drinken', 'Snacks', 'Overig'] as const
export type Kind = (typeof KINDS)[number]

export type Supply = {
  id: string; household_id: string; name: string; kind: Kind; owner: string | null; ah_id: string | null
  count: number; every_days: number; next_due: string; on_delivery: string | null
  /** A one-off for that day ("Iets extra?"), not a product with a rhythm; once_after: a delivery after it is fine. */
  once_for: string | null; once_after: boolean; done: boolean
}

export type SupplyProduct = {
  id: string; name: string; brand: string | null; unit: string | null; price_cents: number | null
  bonus: string | null; bonus_until: string | null; image: string | null
}
const PRODUCT_COLS = 'id, name, brand, unit, price_cents, bonus, bonus_until, image'

/** A starting list: name, a plain AH product to start with (changeable per product), how many days it lasts two. */
export const STARTER: { kind: Kind; name: string; ah: string; days: number }[] = [
  { kind: 'Wassen', name: 'Wasmiddel', ah: '570812', days: 35 },          // AH Wasmiddel kleur, 25 wasbeurten
  { kind: 'Wassen', name: 'Wasverzachter', ah: '583312', days: 42 },      // AH geconcentreerd, 30 wasbeurten
  { kind: 'Afwas', name: 'Vaatwastabletten', ah: '232662', days: 35 },    // AH Power all in 1, 40 stuks
  { kind: 'Afwas', name: 'Afwasmiddel', ah: '51855', days: 42 },          // AH original 0,5 l
  { kind: 'Afwas', name: 'Vaatwasserzout', ah: '164909', days: 91 },      // AH 2 kg
  { kind: 'Afwas', name: 'Glansspoelmiddel', ah: '164895', days: 91 },    // Finish 400 ml
  { kind: 'Schoonmaak', name: 'Allesreiniger', ah: '127997', days: 56 },  // AH citrus 1,25 l
  { kind: 'Schoonmaak', name: 'WC-reiniger', ah: '479872', days: 42 },    // AH citrus 1 l
  { kind: 'Schoonmaak', name: 'Sponsjes', ah: '492713', days: 42 },       // AH schuurspons zacht, 3 stuks
  { kind: 'Badkamer', name: 'Shampoo', ah: '221543', days: 42 },          // Palmolive 350 ml
  { kind: 'Badkamer', name: 'Douchegel', ah: '549626', days: 28 },        // Fa 250 ml
  { kind: 'Badkamer', name: 'Tandpasta', ah: '553430', days: 35 },        // Prodent 75 ml
  { kind: 'Badkamer', name: 'Deodorant', ah: '3005', days: 35 },          // Fa spray 150 ml
  { kind: 'Badkamer', name: 'Handzeep', ah: '406070', days: 91 },         // Etos navul 1 l
  { kind: 'Papier', name: 'Toiletpapier', ah: '571275', days: 28 },       // AH 3-laags 8=12 rollen
  { kind: 'Papier', name: 'Keukenrol', ah: '584469', days: 28 },          // AH sterk 3=6 rollen
  { kind: 'Papier', name: 'Vuilniszakken', ah: '136149', days: 42 },      // AH pedaalemmerzakken 50 stuks
  { kind: 'Koffie en thee', name: 'Koffie', ah: '161534', days: 21 },     // Perla koffiebonen 500 g
  { kind: 'Koffie en thee', name: 'Thee', ah: '381377', days: 42 },       // AH Engelse melange 50 stuks
  { kind: 'Overig', name: 'Aluminiumfolie', ah: '213910', days: 91 },     // AH 30 meter
]

/** Days it lasts this household: a rhythm for two, scaled by how many there are, in whole weeks. */
export function suggestDays(daysForTwo: number, people: number) {
  const weeks = Math.round((daysForTwo * 2) / Math.max(people, 1) / 7)
  return Math.min(Math.max(weeks, 1), 52) * 7
}

export async function loadSupplies(householdId: string) {
  const { data, error } = await supabase.from('supplies').select('*').eq('household_id', householdId).is('once_for', null).order('name')
  if (error) throw error
  return data as Supply[]
}
export async function loadProducts(ids: string[]) {
  if (!ids.length) return new Map<string, SupplyProduct>()
  const { data, error } = await supabase.from('products').select(PRODUCT_COLS).eq('store', 'ah').in('id', ids)
  if (error) throw error
  return new Map((data as SupplyProduct[]).map((p) => [p.id, p]))
}
/** AH products matching every word typed (the whole range: cleaning, drugstore, drinks, snacks...). */
export async function searchProducts(q: string) {
  let query = supabase.from('products').select(PRODUCT_COLS).eq('store', 'ah')
  for (const w of q.trim().split(/\s+/).filter(Boolean)) query = query.ilike('name', `%${w}%`)
  const { data, error } = await query.order('price_cents', { ascending: true, nullsFirst: false }).limit(40)
  if (error) throw error
  return data as SupplyProduct[]
}
export const sync = async (householdId: string) => {
  const { error } = await supabase.rpc('sync_supplies', { p_household: householdId })
  if (error) throw error
}

/** The starting list: each with its AH product, half a round from now (there is usually some left in the house). */
export async function addStarter(householdId: string, picks: typeof STARTER, people: number) {
  const known = await loadProducts(picks.map((s) => s.ah))   // a product AH no longer sells: none yet, pick one later
  const rows = picks.map((s) => {
    const every = suggestDays(s.days, people)
    return { household_id: householdId, name: s.name, kind: s.kind, ah_id: known.has(s.ah) ? s.ah : null,
      every_days: every, next_due: addDays(todayISO(), Math.round(every / 2)) }
  })
  const { error } = await supabase.from('supplies').insert(rows)
  if (error) throw error
  await sync(householdId)
}

export async function saveSupply(householdId: string, s: Partial<Supply> & { name: string }) {
  const row = { name: s.name, kind: s.kind ?? 'Overig', owner: s.owner ?? null, ah_id: s.ah_id ?? null,
    count: s.count ?? 1, every_days: s.every_days ?? 28 }
  const { error } = s.id
    ? await supabase.from('supplies').update(row).eq('id', s.id)
    : await supabase.from('supplies').insert({ ...row, household_id: householdId, next_due: s.next_due ?? addDays(todayISO(), Math.round(row.every_days / 2)) })
  if (error) throw error
  await sync(householdId)
}

export async function removeSupply(id: string) {
  const { error } = await supabase.from('supplies').delete().eq('id', id)
  if (error) throw error
}

/** "Op!": on the first delivery still to order. */
export async function supplyOut(id: string) {
  const { error } = await supabase.rpc('supply_out', { p_supply: id })
  if (error) throw error
}

/** Back to "not yet": the next round as planned (the database takes it off the delivery). */
export async function supplyNotYet(householdId: string, s: Supply) {
  const { error } = await supabase.from('supplies').update({ next_due: addDays(todayISO(), s.every_days) }).eq('id', s.id)
  if (error) throw error
  await sync(householdId)
}
