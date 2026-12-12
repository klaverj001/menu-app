// "Iets extra?" on a day: guests for dinner (its groceries scale, set_day_guests), one-off drinks and snacks for
// that day (a supply with once_for; sync_supplies puts it on the last delivery still to order that arrives by then),
// and a different dinner for the guests (a 'wish' note for the planner).
import { supabase } from './supabase'
import type { Delivery } from './types'
import { sync, type SupplyProduct } from './supplies'

export async function setGuests(householdId: string, day: string, guests: number) {
  const { error } = await supabase.rpc('set_day_guests', { p_household: householdId, p_day: day, p_guests: guests })
  if (error) throw error
}

export async function addExtra(householdId: string, day: string, p: SupplyProduct | { name: string; id?: undefined }, count: number, after: boolean) {
  const { error } = await supabase.from('supplies').insert({ household_id: householdId, name: p.name.slice(0, 80), kind: 'Overig',
    ah_id: p.id ?? null, count, once_for: day, once_after: after, every_days: 7 })
  if (error) throw error
  await sync(householdId)
}
export async function setExtraCount(householdId: string, id: string, count: number) {
  const { error } = count > 0
    ? await supabase.from('supplies').update({ count }).eq('id', id)
    : await supabase.from('supplies').delete().eq('id', id)
  if (error) throw error
  await sync(householdId)
}
/** Extras for a day that no delivery brings in time: put them on the first delivery after it after all. */
export async function extrasAfter(householdId: string, ids: string[]) {
  const { error } = await supabase.from('supplies').update({ once_after: true }).in('id', ids)
  if (error) throw error
  await sync(householdId)
}

/** The delivery an extra for that day goes with: the last one still to order that arrives on or before it. */
export function deliveryBy(deliveries: Delivery[], day: string, today: string) {
  return deliveries.filter((d) => !['ordered', 'skipped'].includes(d.status) && d.delivers_on >= today && d.delivers_on <= day)
    .sort((a, b) => b.delivers_on.localeCompare(a.delivers_on))[0]
}

/** A different dinner for the guests: the planner picks or makes one (usually within a few minutes). */
export async function askDinner(householdId: string, day: string, guests: number, text: string) {
  const body = `Avondeten${guests ? ` (met ${guests} ${guests === 1 ? 'gast' : 'gasten'})` : ''}: ${text}`
  const { error } = await supabase.from('notes').insert({ household_id: householdId, kind: 'wish', from_date: day, to_date: day, body })
  if (error) throw error
}

/** Recipe amounts for more people: every number in "300 g kip" or "½ courgette" times the factor, sensibly rounded. */
export function scaleIngredient(line: string, factor: number) {
  if (factor === 1) return line
  return line.replace(/(\d+(?:[.,]\d+)?|½|¼|¾)/, (m) => {
    const n = m === '½' ? 0.5 : m === '¼' ? 0.25 : m === '¾' ? 0.75 : Number(m.replace(',', '.'))
    const v = n * factor
    const r = v >= 50 ? Math.round(v / 10) * 10 : v >= 10 ? Math.round(v) : Math.round(v * 2) / 2
    return String(r).replace('.', ',').replace(/,5$/, '½').replace(/^0½$/, '½')
  })
}
