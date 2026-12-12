// Comparing shops (no AI): which shop sells each list line cheapest, and this week's offers that match what a
// household uses. Run by `cli.ts shops` from the watcher every minute; it only does what is due:
//   - normal prices: once a day the open Checkjebon price file (github.com/supermarkt/checkjebon, MIT, "may be
//     reused in other projects"), kept on this PC in engine/cache, not in the database;
//   - offers: once a day from the shops' own pages (Dekamarkt, Aldi) and the app's AH products (Bonus);
//     Vomar's folder has no text offers: the planner reads its pages (`cli.ts folder vomar`, then import-offers);
//     Lidl's folder isn't readable without Lidl's internal data service, so Lidl has only its folder tile;
//   - per household with shops: price_compare for every open list and household_deals, whenever something changed;
//   - Monday from 08:00: one notification per household with this week's matching offers.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SupabaseClient } from '@supabase/supabase-js'

const here = dirname(fileURLToPath(import.meta.url))
const CACHE = join(here, 'cache')
const STATE = join(CACHE, 'shops-state.json')
const PRICES = join(CACHE, 'prices.json')
export const PLANNER_TMP = 'C:/Users/Jimmy/Documents/meal-planner/tmp'
const UA = 'Mozilla/5.0 (compatible; HelloKlaver/1.0; household meal planner)'

export const CHAINS = ['ah', 'dekamarkt', 'vomar', 'aldi', 'lidl'] as const
export type Chain = typeof CHAINS[number]
export const CHAIN_NAME: Record<Chain, string> = { ah: 'AH', dekamarkt: 'Dekamarkt', vomar: 'Vomar', aldi: 'Aldi', lidl: 'Lidl' }
/** Shops with normal prices in the price file (Aldi publishes none). */
const PRICED: Chain[] = ['ah', 'dekamarkt', 'vomar', 'lidl']
const LINK: Record<string, string> = {
  ah: 'https://www.ah.nl/producten/product/', dekamarkt: 'https://www.dekamarkt.nl/boodschappen/x/x/x/',
  vomar: 'https://www.vomar.nl/producten/', lidl: 'https://boodschaapje.nl/product/',
}

type State = { prices_on?: string; offers_on?: string; vomar_checked?: number; vomar_new?: { slot: string; slug: string }[]; sig?: string }
const readState = (): State => { try { return JSON.parse(readFileSync(STATE, 'utf8')) } catch { return {} } }
const writeState = (s: State) => { mkdirSync(CACHE, { recursive: true }); writeFileSync(STATE, JSON.stringify(s, null, 1)) }
/** Vomar folders the planner still has to read (todo's `folders`). */
export const vomarToRead = () => readState().vomar_new ?? []
/** A folder was read (import-offers): off the to-read list at once, not only at the next hourly check. */
export function folderRead(source: string) {
  const st = readState()
  st.vomar_new = (st.vomar_new ?? []).filter((v) => `vomar:${v.slug}` !== source)
  writeState(st)
}

const amsterdam = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
const hourNow = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }))
function addDays(iso: string, n: number) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function monday(iso: string) { const d = new Date(iso + 'T12:00:00Z'); return addDays(iso, -((d.getUTCDay() + 6) % 7)) }
export function isoWeek(iso: string) {
  const d = new Date(iso + 'T12:00:00Z'); const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  return `${d.getUTCFullYear()}-W${String(1 + Math.round(((+d - +first) / 864e5 - 3 + ((first.getUTCDay() + 6) % 7)) / 7)).padStart(2, '0')}`
}

async function get(url: string) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'nl-NL' } })
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return r
}

// ---------- words and sizes ----------

const STOP = new Set(('ah picnic jumbo lidl aldi vomar deka dekamarkt slagershuys de het een met en of voor van in op per stuk stuks '
  + 'gram kilo liter pak zak fles flessen blik pot bak doos los alle soorten bio biologisch vers verse avonds anders even vriezer '
  + 'dinsdag woensdag fruit naturel original classic ongeveer circa extra light pack').split(' '))
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const SAME: Record<string, string> = { rode: 'rood', gele: 'geel', groene: 'groen', witte: 'wit', zwarte: 'zwart' }
export function words(s: string) {
  return fold(s).replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => SAME[w] ?? w)
}
const stem = (w: string) => (w.length > 5 ? w.replace(/(jes|en|s)$/, '') : w)

export type Size = { n: number; base: 'g' | 'st' }   // grams or millilitres (taken as one) / pieces
export function parseSize(s: string | null | undefined): Size | null {
  if (!s) return null
  const t = fold(s).replace(/(\d),(\d)/g, '$1.$2')
  const unit = (u: string, n: number): Size | null => {
    if (/^(kg|kilo)/.test(u)) return { n: n * 1000, base: 'g' }
    if (/^(g|gr|gram)$/.test(u)) return { n, base: 'g' }
    if (/^(l|ltr|liter)$/.test(u)) return { n: n * 1000, base: 'g' }
    if (u === 'cl') return { n: n * 10, base: 'g' }
    if (u === 'ml') return { n, base: 'g' }
    if (/^(st|stuks?|rollen|wasbeurten|tabletten|zakjes|eieren)$/.test(u)) return { n, base: 'st' }
    return null
  }
  const multi = t.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*([a-z]+)/)
  if (multi) { const u = unit(multi[3], Number(multi[2])); if (u) return { ...u, n: u.n * Number(multi[1]) } }
  const one = t.match(/(\d+(?:\.\d+)?)\s*(kg|kilo|gram|gr|g|liter|ltr|l|cl|ml|stuks|stuk|st|rollen|wasbeurten|tabletten|zakjes|eieren)\b/)
  if (one) return unit(one[2], Number(one[1]))
  if (/per stuk|^stuk$/.test(t)) return { n: 1, base: 'st' }
  return null
}

// ---------- normal prices ----------

type PriceRow = { chain: Chain; name: string; link: string; cents: number; size: string; w: string[]; joined: string; sz: Size | null }
let priceCache: PriceRow[] | null = null
function loadPrices(): PriceRow[] {
  if (priceCache) return priceCache
  if (!existsSync(PRICES)) return (priceCache = [])
  const file = JSON.parse(readFileSync(PRICES, 'utf8')) as { n: string; d: { n: string; l: string; p: number; s: string }[] }[]
  const rows: PriceRow[] = []
  for (const shop of file) {
    if (!PRICED.includes(shop.n as Chain)) continue
    for (const p of shop.d) {
      if (!(p.p >= 0.15)) continue   // a few cents: a mistake in the source
      const w = words(p.n)
      rows.push({ chain: shop.n as Chain, name: p.n.replace(/-\d{5,}$/, ''), link: LINK[shop.n] + p.l, cents: Math.round(p.p * 100), size: p.s,
        w, joined: w.join(''), sz: parseSize(p.s) ?? parseSize(p.n) })
    }
  }
  return (priceCache = rows)
}
async function fetchPrices() {
  const r = await get('https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json')
  const all = await r.json() as { n: string }[]
  const keep = all.filter((s) => PRICED.includes(s.n as Chain))
  if (!keep.length) throw new Error('price file: none of our shops in it')
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(PRICES, JSON.stringify(keep))
  priceCache = null
}

// ---------- matching ----------

/** A word names the product when it is the word itself or a form of it ("citroenen", "puntpaprika" for "citroen",
 *  "paprika"), not a longer word that only starts with it ("honinggoud", "uiensoep", "eierwafels"). */
const INFLECT = new Set(['', 'e', 'n', 'en', 's', 'es', 't', 'je', 'jes', 'tje', 'tjes', 'ren', 'eren'])
function names(k: string, h: string) {
  const a = stem(k), b = stem(h)
  return b === a || (b.startsWith(a) && INFLECT.has(b.slice(a.length))) || (h.startsWith(a) && INFLECT.has(h.slice(a.length)))
    || (b.endsWith(a) && b.length - a.length >= 3)
}
/** Does a product name every word of the list line? Then how many words does it have extra. */
function named(kws: string[], w: string[], joined: string): number | null {
  for (const k of kws) if (!w.some((x) => names(k, x)) && !(stem(k).length >= 7 && joined.includes(stem(k)))) return null
  return w.filter((x) => !kws.some((k) => names(k, x))).length
}
/** Does a text contain every word of the list line (also inside longer words)? Then how many words extra. */
function fit(kws: string[], w: string[], joined: string): number | null {
  for (const k of kws) if (!w.some((x) => x.includes(stem(k))) && !joined.includes(stem(k))) return null
  return w.filter((x) => !kws.some((k) => x.includes(stem(k)) || stem(k).includes(x))).length
}

export type Best = { chain: Chain; product: string; size: string; link: string; packs: number; cost: number }
/** The best product per shop for one list line ("2× Magere kwark 500 g"): fewest extra words first, then cheapest
 *  for the amount needed. Lines whose words fit nothing at a shop get nothing there. */
export function bestPerShop(item: string, count: number, shops: Chain[]): Best[] {
  const kws = words(item)
  if (!kws.length) return []
  const need = parseSize(item)
  const out: Best[] = []
  for (const chain of shops) {
    const cands: { p: PriceRow; extra: number; packs: number; cost: number; sized: boolean }[] = []
    for (const p of loadPrices()) {
      if (p.chain !== chain) continue
      const extra = named(kws, p.w, p.joined)
      if (extra === null || extra > (chain === 'vomar' ? 0 : 4)) continue   // Vomar: few products online, so only exact names
      let packs = count
      const sized = !!(need && p.sz && need.base === p.sz.base)
      if (need && p.sz && need.base === p.sz.base) {
        packs = Math.max(1, Math.ceil((need.n * count) / p.sz.n - 0.1))
        if (packs > count * 4) continue   // a tiny pack for a big need: another product
        if (p.sz.n > need.n * count * 3) continue   // a catering size
      }
      cands.push({ p, extra, packs, cost: packs * p.cents, sized })
    }
    if (!cands.length) continue
    // The closest name first; with a size on the line, a product with a comparable size; then the cheapest.
    const min = Math.min(...cands.map((c) => c.extra))
    let pool = cands.filter((c) => c.extra === min)
    if (need && pool.some((c) => c.sized)) pool = pool.filter((c) => c.sized)
    const best = pool.sort((a, b) => a.cost - b.cost)[0]
    out.push({ chain, product: best.p.name, size: best.p.size, link: best.p.link, packs: best.packs, cost: best.cost })
  }
  return out
}

/** Words that describe rather than name the product ("magere", "geraspte"): skipped when looking for an offer's
 *  main word. */
const SOFT = new Set(('mager magere vol volle halfvolle jong jonge belegen oud oude goudse hollandse rode gele groene witte zwarte '
  + 'grote kleine mini biologische fijne grove gesneden geraspte gerookte gegaarde gemarineerde gekookte ongezouten gezouten '
  + 'premium luxe echte heerlijke romige zachte malse').split(' '))
const same = (k: string, w: string) => w.includes(stem(k)) || stem(k).includes(stem(w))

/** Does an offer fit a list line or a Voorraad item? Every word of the line is in the offer, and the offer's main
 *  word (the first after the brand that isn't a describing word) is one of them: "Citroenen" fits "Citroen",
 *  "Dettol doekjes citroen" doesn't. Titles that may still start with a brand (Dekamarkt) may use their second word. */
function offerFits(item: string, o: { title: string; detail: string | null; brand: string | null; chain: Chain }) {
  const kws = words(item)
  if (!kws.length) return false
  const brand = new Set(words(o.brand ?? ''))
  const tw = words(o.title).filter((w) => !brand.has(w))
  const all = [...tw, ...words(o.detail ?? '')]
  if (fit(kws, all, all.join('')) === null) return false
  const main = tw.filter((w) => !SOFT.has(w))
  const heads = main.slice(0, o.chain === 'dekamarkt' ? 2 : 1)
  if (!heads.some((h) => kws.some((k) => names(k, h)))) return false
  if (/\smet\s/i.test(` ${o.title} `) && !/\smet\s/i.test(` ${item} `)) return false   // "wortel met hummus" is a snack
  return main.filter((w) => !kws.some((k) => same(k, w))).length <= 3
}

// ---------- offers ----------

type Offer = { chain: Chain; title: string; brand?: string | null; detail?: string | null; deal?: string | null; price_cents?: number | null; was_cents?: number | null
  valid_from: string; valid_to: string; link?: string | null; image?: string | null; source: string }

/** Dekamarkt: the offers page carries its data as Nuxt's payload (offerId, headerText, prices, start/end dates). */
async function dekaOffers(): Promise<Offer[]> {
  const html = await (await get('https://www.dekamarkt.nl/aanbiedingen')).text()
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!m) throw new Error('Dekamarkt: no offer data on the page')
  const a = JSON.parse(m[1]) as unknown[]
  const val = (i: unknown) => (typeof i === 'number' ? a[i] : i)
  const out: Offer[] = []
  for (const o of a) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || !('offerId' in o) || !('headerText' in o)) continue
    const r = o as Record<string, unknown>
    const title = String(val(r.headerText) ?? '').trim()
    const start = String(val(r.startDate) ?? '').slice(0, 10), end = String(val(r.endDate) ?? '').slice(0, 10)
    if (!title || !/^\d{4}-/.test(start) || !/^\d{4}-/.test(end)) continue
    const price = Number(val(r.offerPrice)), was = Number(val(r.normalPrice))
    const img = val(r.image)
    out.push({ chain: 'dekamarkt', title, detail: String(val(r.subText) ?? '').trim() || null, deal: String(val(r.textPriceSign) ?? '').trim() || null,
      price_cents: price > 0 ? Math.round(price * 100) : null, was_cents: was > 0 ? Math.round(was * 100) : null,
      valid_from: start, valid_to: end, link: 'https://www.dekamarkt.nl/aanbiedingen',
      image: img ? `https://web-fileserver.dekamarkt.nl/offers/${encodeURIComponent(String(img))}?width=190` : null, source: 'page' })
  }
  return out
}

/** Aldi: product tiles under headings "Vanaf maandag / woensdag / vrijdag / zaterdag", valid until Sunday. */
async function aldiOffers(): Promise<Offer[]> {
  const html = await (await get('https://www.aldi.nl/aanbiedingen.html')).text()
  const mon = monday(amsterdam())
  const DAYS: Record<string, number> = { maandag: 0, dinsdag: 1, woensdag: 2, donderdag: 3, vrijdag: 4, zaterdag: 5, zondag: 6 }
  const heads = [...html.matchAll(/<h[12][^>]*>\s*Vanaf (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)\s*<\/h[12]>/gi)]
    .map((h) => ({ at: h.index!, day: DAYS[h[1].toLowerCase()] }))
  const dec = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/<!-- -->/g, '').trim()
  const out: Offer[] = []
  const parts = html.split('class="product-tile"')
  let at = parts[0].length
  for (const t of parts.slice(1)) {
    const pos = at; at += t.length + 'class="product-tile"'.length
    const name = t.match(/data-testid="product-name">([^<]+)</)?.[1]
    const price = t.match(/data-testid="tag-current-price-amount">([\d.,]+)</)?.[1]
    if (!name || !price) continue
    const brand = t.match(/data-testid="brand-name">([^<]+)</)?.[1]
    const promo = t.match(/data-testid="tag-promo-label">([^<]+)</)?.[1]
    const unit = t.match(/data-testid="tag-sales-unit">([^<]+)</)?.[1]
    const link = t.match(/href="(https:\/\/www\.aldi\.nl\/product\/[^"]+)"/)?.[1]
    const img = t.match(/\ssrc="(https:\/\/prd\.an-pcm\.com[^"?]+)/)?.[1]
    const head = heads.filter((h) => h.at < pos).pop()
    out.push({ chain: 'aldi', title: dec(name), brand: brand ? dec(brand) : null, detail: unit ? dec(unit) : null,
      deal: promo ? dec(promo) : null, price_cents: Math.round(Number(price.replace(',', '.')) * 100), was_cents: null,
      valid_from: addDays(mon, head?.day ?? 0), valid_to: addDays(mon, 6), link: link ?? 'https://www.aldi.nl/aanbiedingen.html',
      image: img ? `${img}?width=360` : null, source: 'page' })
  }
  const seen = new Set<string>()
  return out.filter((o) => { const k = `${o.title}|${o.detail}|${o.valid_from}`; if (seen.has(k)) return false; seen.add(k); return true })
}

/** AH: the Bonus the app already keeps per product. */
async function ahOffers(db: SupabaseClient): Promise<Offer[]> {
  const today = amsterdam()
  const out: Offer[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('products').select('id, name, brand, unit, price_cents, was_cents, bonus, bonus_until, image')
      .eq('store', 'ah').not('bonus', 'is', null).or(`bonus_until.is.null,bonus_until.gte.${today}`).range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const p of data ?? []) out.push({ chain: 'ah', title: p.name, brand: p.brand, detail: p.unit, deal: p.bonus, price_cents: p.price_cents, was_cents: p.was_cents,
      valid_from: today, valid_to: p.bonus_until ?? addDays(monday(today), 6), link: `https://www.ah.nl/producten/product/wi${p.id}`, image: p.image, source: 'page' })
    if ((data ?? []).length < 1000) break
  }
  return out
}

export async function saveOffers(db: SupabaseClient, chain: Chain, source: string, offers: Offer[]) {
  const del = source === 'page'
    ? await db.from('store_offers').delete().eq('chain', chain).eq('source', 'page')
    : await db.from('store_offers').delete().eq('chain', chain).eq('source', source)
  if (del.error) throw new Error(del.error.message)
  for (let i = 0; i < offers.length; i += 500) {
    const { error } = await db.from('store_offers').insert(offers.slice(i, i + 500).map((o) => ({ ...o, chain, source })))
    if (error) throw new Error(error.message)
  }
  // Offers that ended more than a week ago go.
  await db.from('store_offers').delete().lt('valid_to', addDays(amsterdam(), -7))
}

// ---------- Vomar folder (read by the planner) ----------

const VOMAR_SLOTS = ['folder-deze-week', 'folder-volgende-week']
async function vomarSlugs() {
  const out: { slot: string; slug: string }[] = []
  for (const slot of VOMAR_SLOTS) {
    let r: Response
    // Between folders (Saturday evening until the new one is up) Vomar has no next week's folder: nothing to read yet.
    try { r = await get(`https://view.publitas.com/${slot}`) }
    catch (e) { if (slot === 'folder-volgende-week' && /HTTP 404$/.test((e as Error).message)) continue; throw e }
    const slug = new URL(r.url).pathname.split('/').filter(Boolean)[1]
    await r.body?.cancel()
    if (slug) out.push({ slot, slug })
  }
  return out
}
/** One Vomar folder for the planner: its pages as images under meal-planner/tmp plus the text printed on them. */
export async function vomarFolder(slot: string) {
  const r = await get(`https://view.publitas.com/${slot}`)
  const base = r.url.replace(/[?#].*$/, '').replace(/\/$/, '')
  await r.body?.cancel()
  const slug = base.split('/').pop()!
  const spreads = await (await get(`${base}/spreads.json`)).json() as { pages: { number: number; text?: string; images: Record<string, string> }[] }[]
  const dir = join(PLANNER_TMP, 'folders', `vomar-${slug}`)
  mkdirSync(dir, { recursive: true })
  const pages = []
  for (const s of spreads) for (const p of s.pages) {
    const img = p.images.at1000 ?? p.images.at1200 ?? Object.values(p.images)[0]   // prices stay readable, half the size
    const file = join(dir, `p${String(p.number).padStart(2, '0')}.jpg`)
    if (!existsSync(file)) writeFileSync(file, Buffer.from(await (await get(new URL(img, 'https://view.publitas.com').href)).arrayBuffer()))
    pages.push({ page: p.number, file: file.replace(/\\/g, '/'), text: (p.text ?? '').replace(/\n{2,}/g, '\n').trim() })
  }
  return { chain: 'vomar', slot, slug, source: `vomar:${slug}`, pages }
}

// ---------- per household ----------

async function lines(db: SupabaseClient, hh: string, today: string) {
  const { data: ds, error } = await db.from('deliveries').select('id, delivers_on, status, shopping').eq('household_id', hh)
    .gte('delivers_on', today).not('status', 'in', '(ordered,skipped)')
  if (error) throw new Error(error.message)
  return ds ?? []
}

async function compareHousehold(db: SupabaseClient, h: { id: string; shops: Chain[] }, offers: OfferRow[], today: string) {
  const ds = await lines(db, h.id, today)
  const priced = h.shops.filter((s) => PRICED.includes(s))
  const rows: Record<string, unknown>[] = []
  for (const d of ds) {
    const seen = new Set<string>()
    for (const l of (d.shopping ?? []) as { item: string; count: number }[]) {
      if (!(l.count > 0) || seen.has(l.item)) continue
      seen.add(l.item)
      for (const b of bestPerShop(l.item, l.count, priced)) {
        rows.push({ delivery_id: d.id, household_id: h.id, item: l.item, chain: b.chain, product: b.product, size: b.size || null,
          link: b.link, packs: b.packs, cost_cents: b.cost })
      }
    }
  }
  const del = await db.from('price_compare').delete().eq('household_id', h.id)
  if (del.error) throw new Error(del.error.message)
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('price_compare').insert(rows.slice(i, i + 500))
    if (error) throw new Error(error.message)
  }

  // Offers for things the household uses: its open lists, its Voorraad (and day extras).
  const { data: sup } = await db.from('supplies').select('name').eq('household_id', h.id).eq('done', false)
  const used = [...new Set([...ds.flatMap((d) => ((d.shopping ?? []) as { item: string; count: number }[]).filter((l) => l.count > 0).map((l) => l.item)),
    ...(sup ?? []).map((s) => s.name as string)])]
  const deals: Record<string, unknown>[] = []
  for (const o of offers) {
    if (!h.shops.includes(o.chain)) continue
    const hit = used.find((u) => offerFits(u, o))
    if (hit) deals.push({ household_id: h.id, offer_id: o.id, item: hit })
  }
  const dd = await db.from('household_deals').delete().eq('household_id', h.id)
  if (dd.error) throw new Error(dd.error.message)
  if (deals.length) {
    const { error } = await db.from('household_deals').insert(deals)
    if (error) throw new Error(error.message)
  }
  return { lines: rows.length, deals: deals.length }
}

type OfferRow = { id: string; chain: Chain; title: string; detail: string | null; brand: string | null }
async function currentOffers(db: SupabaseClient, today: string) {
  const out: OfferRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('store_offers').select('id, chain, title, detail, brand').gte('valid_to', today).lte('valid_from', addDays(today, 7)).range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }
  return out
}

/** The watcher's job every minute: whatever is due. `force`: everything now. */
export async function shopsTick(db: SupabaseClient, push: (hh: string, title: string, body: string, o: { tag?: string; url?: string }) => Promise<unknown>, force = false) {
  const st = readState()
  const today = amsterdam(), hour = hourNow()
  const did: string[] = []
  const errors: string[] = []
  if (force || (st.prices_on !== today && hour >= 7) || !existsSync(PRICES)) {
    try { await fetchPrices(); st.prices_on = today; did.push('prices') } catch (e) { errors.push(`prices: ${(e as Error).message}`) }
  }
  if (force || (st.offers_on !== today && hour >= 7)) {
    for (const [chain, read] of [['dekamarkt', dekaOffers], ['aldi', aldiOffers], ['ah', () => ahOffers(db)]] as [Chain, () => Promise<Offer[]>][]) {
      try { const o = await read(); if (o.length) await saveOffers(db, chain, 'page', o); did.push(`${chain} ${o.length}`) }
      catch (e) { errors.push(`${chain}: ${(e as Error).message}`) }
    }
    st.offers_on = today
  }
  if (force || Date.now() - (st.vomar_checked ?? 0) > 3600_000) {
    st.vomar_checked = Date.now()   // also after a failure: try again in an hour, not every minute
    try {
      const slugs = await vomarSlugs()
      const { data } = await db.from('store_offers').select('source').eq('chain', 'vomar')
      const have = new Set((data ?? []).map((r) => r.source))
      st.vomar_new = slugs.filter((s) => !have.has(`vomar:${s.slug}`))
    } catch (e) { errors.push(`vomar: ${(e as Error).message}`) }
  }

  // Comparisons: again whenever a list, the shops, the offers or the prices changed. Only for households that shop
  // themselves: ordering at AH or Picnic, only that store's prices count.
  const { data: hs, error } = await db.from('households').select('id, name, shops, deals_week, store').not('shops', 'is', null).is('store', null)
  if (error) throw new Error(error.message)
  const ids = (hs ?? []).map((h) => h.id)
  const { data: dsig } = ids.length ? await db.from('deliveries').select('id, updated_at').in('household_id', ids).gte('delivers_on', today) : { data: [] }
  const { data: osig } = await db.from('store_offers').select('created_at').order('created_at', { ascending: false }).limit(1)
  const { data: ssig } = ids.length ? await db.from('supplies').select('id, count, done').in('household_id', ids) : { data: [] }
  const sig = JSON.stringify([hs, dsig, osig, ssig, st.prices_on])
  if (force || sig !== st.sig) {
    const offers = await currentOffers(db, today)
    for (const h of hs ?? []) {
      const r = await compareHousehold(db, h as { id: string; shops: Chain[] }, offers, today)
      did.push(`${h.name}: ${r.lines} prices, ${r.deals} deals`)
    }
    st.sig = sig
  }

  // Monday from 08:00: this week's offers for each household, once.
  const week = isoWeek(today)
  const dow = new Date(today + 'T12:00:00Z').getUTCDay()
  if (dow >= 1 && dow <= 3 && hour >= 8 && hour < 21) {
    for (const h of hs ?? []) {
      if (h.deals_week === week) continue
      const { data: deals } = await db.from('household_deals').select('item, store_offers(chain, title)').eq('household_id', h.id)
      const list = (deals ?? []) as unknown as { item: string; store_offers: { chain: Chain; title: string } }[]
      if (list.length) {
        const names = [...new Map(list.map((d) => [d.item, d])).values()].map((d) => `${short(d.item)} bij ${CHAIN_NAME[d.store_offers.chain]}`)
        let body = names[0]
        for (const n of names.slice(1)) { const next = `${body}, ${n}`; if (next.length > 70) break; body = next }
        const rest = names.length - body.split(', ').length
        if (rest > 0) body += ` en ${rest} meer`
        await push(h.id, 'Aanbiedingen voor jullie', body.slice(0, 90), { tag: `deals-${week}`, url: '#/folders' })
        did.push(`${h.name}: deals pushed (${list.length})`)
      }
      await db.from('households').update({ deals_week: week }).eq('id', h.id)
    }
  }
  writeState(st)
  return { did, errors, vomar_to_read: st.vomar_new ?? [] }
}
/** Words of a dinner's main ingredients: offers with one of these are worth a look when choosing dinners. */
const MAIN = ('kip kipfilet kipdij kippen drumstick gehakt rundergehakt rund runder biefstuk stoofvlees varken varkens karbonade '
  + 'schnitzel worst rookworst spek ham kalkoen lam zalm vis kabeljauw tonijn garnalen pangasius koolvis tofu tempeh vega '
  + 'kaas feta halloumi mozzarella eieren paprika courgette broccoli bloemkool spinazie sperziebonen wortel winterpeen prei '
  + 'champignons tomaten aubergine kool spruitjes andijvie boerenkool zuurkool aardappelen krieltjes pasta spaghetti rijst '
  + 'noedels gnocchi wraps tortilla linzen kikkererwten bonen').split(' ')
/** This week's food offers at a household's shops, valid on the day the list is bought (for choosing dinners). */
export async function dealsFor(db: SupabaseClient, hh: string, day: string) {
  const { data: h, error } = await db.from('households').select('store, shops').eq('id', hh).single()
  if (error) throw new Error(error.message)
  if (h.store || !h.shops?.length) return { shops: h.shops ?? [], day, offers: [], note: h.store ? 'orders at a store: no other shops' : 'no shops chosen' }
  const { data, error: e2 } = await db.from('store_offers').select('chain, title, brand, detail, deal, price_cents, was_cents, valid_from, valid_to')
    .in('chain', h.shops).lte('valid_from', day).gte('valid_to', day).limit(5000)
  if (e2) throw new Error(e2.message)
  const seen = new Set<string>()
  const offers = (data ?? []).filter((o) => {
    const w = words(o.title)
    if (!w.some((x) => MAIN.some((m) => names(m, x) || x.startsWith(m)))) return false
    const k = `${o.chain}|${o.title}`
    if (seen.has(k)) return false
    seen.add(k); return true
  })
  // At most 15 per shop (AH alone has thousands of Bonus products), the biggest discounts first.
  const off = (o: { price_cents: number | null; was_cents: number | null }) => (o.was_cents && o.price_cents ? 1 - o.price_cents / o.was_cents : 0.2)
  const picked = h.shops.flatMap((c: string) => offers.filter((o) => o.chain === c).sort((a, b) => off(b) - off(a)).slice(0, 15))
  return { shops: h.shops, day, offers: picked.map((o) => ({ shop: CHAIN_NAME[o.chain as Chain], product: [o.brand, o.title].filter(Boolean).join(' '), detail: o.detail, deal: o.deal,
    price: o.price_cents != null ? (o.price_cents / 100).toFixed(2) : null, until: o.valid_to })) }
}
/** "Magere kwark 500 g" -> "magere kwark" for a notification. */
function short(item: string) {
  return item.replace(/\([^)]*\)/g, '').replace(/\d.*$/, '').trim().toLowerCase() || item
}
