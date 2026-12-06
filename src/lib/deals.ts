// What a number of one product costs, with the store's deal applied. No imports, so the engine uses it too.
// For multi-buy deals ("2 voor €3,99", "1+1 gratis", "2e halve prijs") price_cents is the price of one; the
// deal only counts for whole groups. Single-item deals (percentages, "voor €0,89") are already in price_cents.
export type Offer = { kind: 'bonus' | 'online'; code: string | null; buy: number | null; free: number | null; price: number | null; until: string | null }
export type Priced = { price_cents: number | null; was_cents: number | null; bonus_until: string | null; offer?: Offer | null }

/** The weekly Bonus on that day, if it still runs (online deals are not counted: they need packs). */
const bonusOn = (p: Priced, day: string) => (p.offer?.kind === 'bonus' && (!p.offer.until || p.offer.until >= day) ? p.offer : null)

/** The price of one on that day: after a single-item Bonus ends, the normal price applies again. */
export const unitPrice = (p: Priced, day: string) => (p.was_cents != null && p.bonus_until && p.bonus_until < day ? p.was_cents : p.price_cents) ?? 0

export function lineTotal(p: Priced, count: number, day: string): number {
  const one = unitPrice(p, day)
  const o = bonusOn(p, day)
  if (!o || count < 1) return one * count
  if (o.code === 'DISCOUNT_X_FOR_Y' && o.buy && o.price != null) return Math.floor(count / o.buy) * o.price + (count % o.buy) * one
  if (o.code === 'DISCOUNT_X_PLUS_Y_FREE' && o.buy && o.free) return (count - Math.floor(count / (o.buy + o.free)) * o.free) * one
  if (o.code === 'DISCOUNT_ONE_HALF_PRICE') return count * one - Math.floor(count / 2) * Math.round(one / 2)
  return one * count
}
