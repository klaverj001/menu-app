// Comparing shops: the shops a household visits, where each line of a list is cheapest (price_compare, filled by
// the engine from an open price file), and this week's offers that fit what the household uses (household_deals).
import { supabase } from './supabase'

export const SHOPS = [
  { id: 'ah', name: 'AH', folder: 'https://www.ah.nl/bonus', prices: true },
  { id: 'dekamarkt', name: 'Dekamarkt', folder: 'https://www.dekamarkt.nl/meer/folder', prices: true },
  { id: 'vomar', name: 'Vomar', folder: 'https://www.vomar.nl/acties', prices: true },
  { id: 'aldi', name: 'Aldi', folder: 'https://www.aldi.nl/folders.html', prices: false },
  { id: 'lidl', name: 'Lidl', folder: 'https://www.lidl.nl/c/service-contact-folders/s10008124', prices: true },
] as const
export type ShopId = typeof SHOPS[number]['id']
export const shopName = (id: string) => SHOPS.find((s) => s.id === id)?.name ?? id

export async function setShops(householdId: string, shops: ShopId[]) {
  const { error } = await supabase.rpc('set_shops', { p_household: householdId, p_shops: shops })
  if (error) throw error
}

export type PriceRow = { delivery_id: string; item: string; chain: ShopId; product: string; size: string | null; link: string | null
  packs: number; cost_cents: number; computed_at: string }
export async function loadCompare(householdId: string) {
  const { data, error } = await supabase.from('price_compare').select('*').eq('household_id', householdId)
  if (error) throw error
  return (data ?? []) as PriceRow[]
}

export type Deal = { item: string; offer: { id: string; chain: ShopId; title: string; brand: string | null; detail: string | null; deal: string | null
  price_cents: number | null; was_cents: number | null; valid_from: string; valid_to: string; link: string | null; image: string | null } }
export async function loadDeals(householdId: string) {
  const { data, error } = await supabase.from('household_deals')
    .select('item, offer:store_offers(id, chain, title, brand, detail, deal, price_cents, was_cents, valid_from, valid_to, link, image)')
    .eq('household_id', householdId)
  if (error) throw error
  const seen = new Set<string>()
  // The same offer for several sizes (AH lists each product): once.
  return ((data ?? []) as unknown as Deal[]).filter((d) => d.offer && !seen.has(`${d.offer.chain}|${d.offer.title}|${d.offer.deal}`) && !!seen.add(`${d.offer.chain}|${d.offer.title}|${d.offer.deal}`))
}

export type Summary = {
  shops: ShopId[]                       // shops with prices, cheapest first on the shared lines
  shared: string[]                      // lines every one of those shops has
  totals: Record<string, number>        // per shop, over the shared lines
  split?: { a: ShopId; b: ShopId; total: number; save: number; vs: ShopId }
  items: { item: string; rows: PriceRow[] }[]   // per line, cheapest first
}
/** Totals only over the lines every shop has, so a shop missing products doesn't look cheap; and the best two
 *  shops together when that saves at least €2,50. */
export function summarize(rows: PriceRow[], shops: ShopId[]): Summary {
  const priced = shops.filter((s) => SHOPS.find((x) => x.id === s)?.prices)
  const byItem = new Map<string, PriceRow[]>()
  for (const r of rows) if (priced.includes(r.chain)) byItem.set(r.item, [...(byItem.get(r.item) ?? []), r])
  const items = [...byItem.entries()].map(([item, rs]) => ({ item, rows: rs.sort((a, b) => a.cost_cents - b.cost_cents) }))
  const have = priced.filter((s) => rows.some((r) => r.chain === s))
  const shared = items.filter((i) => have.every((s) => i.rows.some((r) => r.chain === s))).map((i) => i.item)
  const cost = (item: string, s: ShopId) => byItem.get(item)!.find((r) => r.chain === s)!.cost_cents
  const totals = Object.fromEntries(have.map((s) => [s, shared.reduce((n, i) => n + cost(i, s), 0)]))
  const order = [...have].sort((a, b) => totals[a] - totals[b])
  let split: Summary['split']
  if (order.length >= 2 && shared.length) {
    for (const a of order) for (const b of order) {
      if (a >= b) continue
      const total = shared.reduce((n, i) => n + Math.min(cost(i, a), cost(i, b)), 0)
      const save = totals[order[0]] - total
      if (save >= 250 && (!split || total < split.total)) split = { a, b, total, save, vs: order[0] }
    }
  }
  return { shops: order, shared, totals, split, items }
}
