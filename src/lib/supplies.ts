// Huishouden & drogisterij ("Voorraad"): what a household uses that isn't a meal. Each product has a rhythm; the
// database puts it on the right delivery when it is due (sync_supplies), "Op!" makes it due now, and ordering that
// delivery starts its next round. No planner involved.
import { supabase } from './supabase'
import { addDays, todayISO } from './dates'

export const KINDS = ['Wassen', 'Afwas', 'Schoonmaak', 'Badkamer', 'Papier', 'Koffie en thee', 'Overig'] as const
export type Kind = (typeof KINDS)[number]

export type Supply = {
  id: string; household_id: string; name: string; kind: Kind; owner: string | null; ah_id: string | null
  count: number; every_days: number; next_due: string; on_delivery: string | null
}

export type SupplyProduct = {
  id: string; name: string; brand: string | null; unit: string | null; price_cents: number | null
  bonus: string | null; bonus_until: string | null; image: string | null
}
const PRODUCT_COLS = 'id, name, brand, unit, price_cents, bonus, bonus_until, image'
/** Where AH keeps these things. */
const CATS = ['Drogisterij', 'Huishouden', 'Koffie, thee', 'Gezondheid en sport', 'Baby en kind', 'Huisdier', 'Koken, tafelen, vrije tijd']

/** A starting list: name, what to look for at AH, how many days it lasts two people. */
export const STARTER: { kind: Kind; name: string; q: string; days: number }[] = [
  { kind: 'Wassen', name: 'Wasmiddel', q: 'wasmiddel', days: 42 },
  { kind: 'Wassen', name: 'Wasverzachter', q: 'wasverzachter', days: 56 },
  { kind: 'Afwas', name: 'Vaatwastabletten', q: 'vaatwastabletten', days: 35 },
  { kind: 'Afwas', name: 'Afwasmiddel', q: 'afwasmiddel', days: 42 },
  { kind: 'Afwas', name: 'Vaatwasserzout', q: 'vaatwasserzout', days: 91 },
  { kind: 'Afwas', name: 'Glansspoelmiddel', q: 'glansspoel', days: 91 },
  { kind: 'Schoonmaak', name: 'Allesreiniger', q: 'allesreiniger', days: 56 },
  { kind: 'Schoonmaak', name: 'WC-reiniger', q: 'toiletreiniger', days: 42 },
  { kind: 'Schoonmaak', name: 'Sponsjes', q: 'schuursponzen', days: 42 },
  { kind: 'Badkamer', name: 'Shampoo', q: 'shampoo', days: 42 },
  { kind: 'Badkamer', name: 'Douchegel', q: 'douchegel', days: 28 },
  { kind: 'Badkamer', name: 'Tandpasta', q: 'tandpasta', days: 35 },
  { kind: 'Badkamer', name: 'Deodorant', q: 'deodorant', days: 35 },
  { kind: 'Badkamer', name: 'Handzeep', q: 'handzeep', days: 35 },
  { kind: 'Papier', name: 'Toiletpapier', q: 'toiletpapier', days: 21 },
  { kind: 'Papier', name: 'Keukenrol', q: 'keukenpapier', days: 28 },
  { kind: 'Papier', name: 'Vuilniszakken', q: 'pedaalemmerzakken', days: 42 },
  { kind: 'Koffie en thee', name: 'Koffie', q: 'koffiebonen', days: 21 },
  { kind: 'Koffie en thee', name: 'Thee', q: 'thee', days: 42 },
  { kind: 'Overig', name: 'Aluminiumfolie', q: 'aluminiumfolie', days: 91 },
]

/** Days it lasts this household: a rhythm for two, scaled by how many there are, in whole weeks. */
export function suggestDays(daysForTwo: number, people: number) {
  const weeks = Math.round((daysForTwo * 2) / Math.max(people, 1) / 7)
  return Math.min(Math.max(weeks, 1), 52) * 7
}

export async function loadSupplies(householdId: string) {
  const { data, error } = await supabase.from('supplies').select('*').eq('household_id', householdId).order('name')
  if (error) throw error
  return data as Supply[]
}
export async function loadProducts(ids: string[]) {
  if (!ids.length) return new Map<string, SupplyProduct>()
  const { data, error } = await supabase.from('products').select(PRODUCT_COLS).eq('store', 'ah').in('id', ids)
  if (error) throw error
  return new Map((data as SupplyProduct[]).map((p) => [p.id, p]))
}
/** AH products for household use matching the words typed. */
export async function searchProducts(q: string) {
  let query = supabase.from('products').select(PRODUCT_COLS).eq('store', 'ah').in('category', CATS)
  for (const w of q.trim().split(/\s+/).filter(Boolean)) query = query.ilike('name', `%${w}%`)
  const { data, error } = await query.order('price_cents', { ascending: true, nullsFirst: false }).limit(25)
  if (error) throw error
  return data as SupplyProduct[]
}
/** A sensible first pick: AH's own brand if there is one, else the cheapest. */
async function firstPick(q: string) {
  const found = await searchProducts(q)
  return found.find((p) => (p.brand ?? p.name).startsWith('AH')) ?? found[0] ?? null
}

export const sync = async (householdId: string) => {
  const { error } = await supabase.rpc('sync_supplies', { p_household: householdId })
  if (error) throw error
}

/** The starting list: each with its first AH pick, half a round from now (there is usually some left in the house). */
export async function addStarter(householdId: string, picks: typeof STARTER, people: number) {
  const rows = await Promise.all(picks.map(async (s) => {
    const every = suggestDays(s.days, people)
    return { household_id: householdId, name: s.name, kind: s.kind, ah_id: (await firstPick(s.q))?.id ?? null,
      every_days: every, next_due: addDays(todayISO(), Math.round(every / 2)) }
  }))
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
