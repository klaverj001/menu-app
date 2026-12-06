// Keeps our copy of Albert Heijn's range fresh. Each run fetches a few parts of the range (catalog_sources)
// that were not fetched yet this Bonus week (weeks start on Monday), calmly, and saves them in `products`.
// A cron job calls this a dozen times early every morning; after Monday night there is nothing to do and
// it returns at once.
// No login needed: it only reads AH's public product search, and running it more often changes nothing.
import { createClient } from 'npm:@supabase/supabase-js@2'

const AH = 'https://api.ah.nl'
const HEADERS = { 'User-Agent': 'Appie/9.28 (iPhone17,3; iPhone; CPU OS 26_1 like Mac OS X)', 'x-client-name': 'appie-ios', 'x-client-version': '9.28', Accept: 'application/json', 'Content-Type': 'application/json' }
const PAUSE_MS = 1500          // between requests to AH
const MAX_SOURCES = 8          // per run
const TIME_BUDGET_MS = 100_000 // stop starting new work after this
const MAX_PAGES = 3            // AH answers 400 past the 3000th result
const FORGET_DAYS = 15         // products no sync has seen for this long are gone from AH

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const cents = (euros: unknown) => (typeof euros === 'number' ? Math.round(euros * 100) : null)

type AhImage = { width?: number; url?: string }
type AhProduct = {
  webshopId: number; title: string; brand?: string; salesUnitSize?: string; currentPrice?: number; priceBeforeBonus?: number
  isBonus?: boolean; promotionType?: string; bonusMechanism?: string; bonusEndDate?: string; unitPriceDescription?: string
  discountLabels?: { code?: string; defaultDescription?: string; price?: number | null; count?: number | null; freeCount?: number | null; precisePercentage?: number | null }[]
  images?: AhImage[]; mainCategory?: string; subCategory?: string; nutriscore?: string; isOrderable?: boolean; availableOnline?: boolean
}

/** The smallest photo that is still sharp on a phone list (AH has 48, 200, 400 and 800 px). */
function photo(images: AhImage[] = []) {
  const ok = images.filter((i) => i.url && (i.width ?? 0) >= 200).sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return ok[0]?.url ?? images[0]?.url ?? null
}

/** "VOOR 0.89" -> "Voor €0,89", "2 + 1 GRATIS" -> "2 + 1 gratis". */
function offerText(s: string) {
  const t = s.toLowerCase().replace(/(\d+)\.(\d\d)/g, '€$1,$2')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Monday 00:00 of this week, Dutch time (close enough: a Bonus week turns over on Monday). */
function weekStart() {
  const d = new Date(Date.now() + 3600_000)
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return new Date(d.getTime() - 3600_000)
}

function toRow(p: AhProduct, now: string) {
  // Only AH's weekly Bonus is shown as an offer. "AHONLINE" deals (volume voordeel, pakketkorting) are
  // standing online discounts that only count when you buy a bigger amount: the app shows the normal
  // price for one, and the deal is kept in `offer` for the planner.
  const label = p.isBonus ? p.discountLabels?.[0] : undefined
  const online = p.promotionType === 'AHONLINE'
  const deal = online ? undefined : label
  const normal = cents(p.priceBeforeBonus)
  // Multi-buy deals ("2 voor €3,99", "1+1 gratis", "2e halve prijs") only count for whole groups: keep the
  // price of one, and let the app and planner apply the deal per group (src/lib/deals.ts).
  const multi = !!deal && ['DISCOUNT_X_FOR_Y', 'DISCOUNT_X_PLUS_Y_FREE', 'DISCOUNT_ONE_HALF_PRICE'].includes(deal.code ?? '')
  const price = online || multi ? normal ?? cents(p.currentPrice) : cents(p.currentPrice ?? deal?.price ?? p.priceBeforeBonus)
  return {
    store: 'ah', id: String(p.webshopId), name: p.title, brand: p.brand ?? null, unit: p.salesUnitSize ?? null,
    price_cents: price, was_cents: deal && !multi && normal != null && price != null && normal > price ? normal : null,
    bonus: deal ? offerText(deal.defaultDescription ?? p.bonusMechanism ?? 'Bonus') : null,
    bonus_until: deal ? (p.bonusEndDate ?? null) : null,
    // Every deal, package deals included, so the planner can buy the amount that makes a deal count.
    offer: label ? {
      kind: online ? 'online' : 'bonus', code: label.code ?? null, text: offerText(label.defaultDescription ?? p.bonusMechanism ?? ''),
      buy: label.count ?? null, free: label.freeCount ?? null, pct: label.precisePercentage ?? null,
      price: cents(label.price), until: online ? null : (p.bonusEndDate ?? null),
    } : null,
    unit_price: p.unitPriceDescription ?? null, image: photo(p.images), category: p.mainCategory ?? null,
    subcategory: p.subCategory ?? null, nutriscore: p.nutriscore ?? null,
    orderable: p.isOrderable !== false && p.availableOnline !== false, seen_at: now,
  }
}

Deno.serve(async () => {
  const started = Date.now()
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const staleBefore = weekStart().toISOString()
  const { data: sources, error } = await db.from('catalog_sources').select('taxonomy_id, label')
    .eq('store', 'ah').or(`synced_at.is.null,synced_at.lt.${staleBefore}`).order('synced_at', { ascending: true, nullsFirst: true }).limit(MAX_SOURCES)
  if (error) return Response.json({ error: error.message }, { status: 500 })

  if (!sources?.length) {
    // Everything is fresh: forget what AH no longer sells (baskets drop those lines with it).
    const { count } = await db.from('products').delete({ count: 'exact' }).eq('store', 'ah')
      .lt('seen_at', new Date(Date.now() - FORGET_DAYS * 86_400_000).toISOString())
    return Response.json({ fresh: true, removed: count ?? 0 })
  }

  const tok = await fetch(`${AH}/mobile-auth/v1/auth/token/anonymous`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ clientId: 'appie' }) })
  if (!tok.ok) return Response.json({ error: `ah token ${tok.status}` }, { status: 502 })
  const auth = { ...HEADERS, 'x-application': 'AHWEBSHOP', Authorization: `Bearer ${(await tok.json()).access_token}` }

  const done: { label: string; products: number }[] = []
  for (const s of sources) {
    if (Date.now() - started > TIME_BUDGET_MS) break
    const now = new Date().toISOString()
    const seen = new Set<string>()
    try {
      // AH serves at most 3000 results per search (3 pages of 1000). A bigger part of the range is read
      // cheapest-first and then dearest-first, which covers up to 6000.
      for (const sortOn of ['PRICELOWHIGH', 'PRICEHIGHLOW']) {
        let page = 0, pages = 1, total = 0
        while (page < pages) {
          await sleep(PAUSE_MS)
          const url = `${AH}/mobile-services/product/search/v2?query=&taxonomyId=${s.taxonomy_id}&size=1000&page=${page}&sortOn=${sortOn}`
          const res = await fetch(url, { headers: auth })
          if (!res.ok) throw new Error(`ah search ${res.status}`)
          const body = await res.json()
          total = body.page?.totalElements ?? 0
          pages = Math.min(body.page?.totalPages ?? 1, MAX_PAGES)
          const rows = (body.products ?? []).filter((p: AhProduct) => p.webshopId && p.title && !seen.has(String(p.webshopId)))
            .map((p: AhProduct) => toRow(p, now))
          rows.forEach((r: { id: string }) => seen.add(r.id))
          for (let i = 0; i < rows.length; i += 500) {
            const { error: e } = await db.from('products').upsert(rows.slice(i, i + 500), { onConflict: 'store,id' })
            if (e) throw new Error(e.message)
          }
          page++
        }
        if (total <= MAX_PAGES * 1000) break
      }
      await db.from('catalog_sources').update({ synced_at: now, product_count: seen.size }).eq('store', 'ah').eq('taxonomy_id', s.taxonomy_id)
      done.push({ label: s.label, products: seen.size })
    } catch (e) {
      // AH said no (or was slow): stop here and let a later run pick it up again.
      console.warn('catalog-sync', s.label, String(e))
      return Response.json({ done, stopped_at: s.label, error: String(e) })
    }
  }
  return Response.json({ done })
})
