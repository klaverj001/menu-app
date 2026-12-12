// Engine CLI: how the scheduled tasks on Jimmy's PC read and write the app.
// Runs with the service-role key (bypasses row-level security), so it lives only on that PC.
//
//   node C:/Users/Jimmy/Documents/menu-app/engine/cli.ts <command> [args]
//
// Commands (output is JSON unless stated):
//   households                              approved households + store ('ah' | 'picnic' | null), profile age, open notes, Picnic link
//   pending                                 households waiting for approval (the planner does nothing for them)
//   approve <hh> [note]                     let the planner plan for a household (Jimmy decides who)
//   allow-email <email> [note]              let this email create an account (sign-up is invite-only)
//   allowed                                 emails that may sign up
//   profile <hh>                            answers + profile_md
//   profile-md <hh> <file.md>               store the planner's working profile
//   to-review                               households whose finished wizard answers the planner hasn't read yet
//   profile-review <hh> <file.md> [q.json]  after reading the answers: store what the planner understood (shown
//                                           under Home) + follow-up questions (["question", ...]; answered ones kept)
//   notes <hh>                              open notes
//   reply <note-id> <text>                  mark a note done with a reply
//   status <hh> <file.json>                 set the banner {state, headline, detail, delivers_on?}
//   delivery <hh> <file.json>               upsert a delivery by date (see Delivery in src/lib/types.ts). Shopping lines are
//                                           written as with everyone home; a line for dinners carries `days`
//                                           {"<day>": <part of count for that day's dinner>}; days away come off by themselves
//   deliveries <hh>                         upcoming deliveries (shopping counts as with everyone home, no guests; `away` = days off,
//                                           `guests` = {day: n} extra people for that dinner, added by the app)
//   set-days <delivery-id> <file.json>      tag lines with the dinners they are for: {"<item exactly>": {"<day>": n}}
//   skip-delivery <delivery-id>             mark a delivery that won't happen as skipped (not an ordered one)
//   import-plan <hh> <file.json>            write a plan: {period_label, starts_on, ends_on, status, notes,
//                                           days:[{day, week_name, theme, breakfast, lunch, dinner, away}],
//                                           recipes:{slug:{title, time_label, serves, ingredients, steps, kcal, protein_g, meals}}}
//                                           (replaces an existing plan of that household with the same starts_on)
//   recipes <hh>                            the recipe library: slug, title, meals, has photo
//   recipe <hh> <slug>                      one recipe in full
//   import-recipes <hh> <file.json>         add/update recipes {slug:{title, ..., meals:["dinner"]}} (swap options; base = kind: kwark, ei, kip, vega…)
//   upload-photo <hh|shared> <slug> <file>  photo into storage; sets photo_path on matching recipes
//   push <hh> <title> <body> [--tag t] [--url "#/shopping"] [--urgent]
//                                           web push to every phone of the household (dead subscriptions removed)
//   vapid-keys                              print a new VAPID key pair (one-time setup)
//   ah-search <query> [query...]            orderable AH products matching every word (15 per query), with Bonus and package
//                                           deals (offer: {kind bonus|online, text, buy, free, pct, price, until})
//   fill-delivery <delivery-id> <file.json> [--store ah|picnic]
//                                           one store's basket of a delivery (default ah): [{product_id, count, for_item}] where
//                                           for_item is the exact `item` of its shopping line (several: joined with
//                                           " | ", e.g. one 3-pack for three salads); lines without a product show
//                                           as "zelf toevoegen bij AH"; replaces the basket,
//                                           sets totals.<store> {items, total} and status 'filled' (not when ordered)
//   picnic-products <catalog.json>          the planner's Picnic catalog.json into the app's products (store 'picnic')
//   fill-picnic <delivery-id>               the Picnic basket straight from the delivery's shopping list (no search)
//   to-fill                                 deliveries still to order with an empty basket for a store (`empty`:
//                                           ["ah", "picnic"]), so switching store always finds a basket ready
//   delivery-items <delivery-id>            what is in that basket now (count 0 = taken off by the household)
//   link-picnic <hh> <token-file>           store a Picnic token for a household (engine only)
//   picnic-token <hh>                       print a household's Picnic token (for the Python cart scripts)
//   shops [--force]                         comparing shops (no AI): daily price file + offers, comparisons, Monday deals push
//   deals <hh> <day>                        food offers at a self-shopping household's shops, valid on the shopping day
//   folder vomar <slot>                     a Vomar folder (folder-deze-week | folder-volgende-week): page images + text
//   import-offers <chain> <source> <file>   offers read from a folder: [{title, brand, detail, deal, price_cents, was_cents,
//                                           valid_from, valid_to}] (replaces that source's offers)
//   todo                                    one quick check: sends due order reminders (remind), then lists open notes,
//                                           empty baskets, profiles to read and first menus
//                                           (nothing_to_do: true = stop; busy: an earlier run still holds the work)
//   done                                    the app check is finished: release its hold on the work
//   alerts                                  problems the watcher wrote (each shown once) + a watcher that went silent + check
//   check                                   the app's data: meals without recipe/photo, days no shopping day buys for, deliveries without covers
//   remind                                  order reminders (no AI, from 10:00, once per delivery): deliveries within 3 days
//   files [sub/folder] [--find text]        list files under C:/Users/Jimmy/Documents/meal-planner (scheduled runs
//                                           can't use ls/Glob/Grep without a prompt); --find: lines containing text

import { appendFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import * as webpush from 'web-push'
import { lineTotal } from '../src/lib/deals.ts'
import { CHAINS, PLANNER_TMP, dealsFor, folderRead, saveOffers, shopsTick, vomarFolder, vomarToRead, type Chain } from './shops.ts'

const here = dirname(fileURLToPath(import.meta.url))

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  try {
    for (const line of readFileSync(join(here, '.env'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch { /* fall back to process env */ }
  return { ...env, ...(process.env as Record<string, string>) }
}

const env = loadEnv()
const [cmd, ...args] = process.argv.slice(2)

function out(v: unknown) { console.log(JSON.stringify(v, null, 1)) }
function fail(msg: string): never { console.error(msg); process.exit(1) }
function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const readJson = (f: string) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))

if (cmd === 'vapid-keys') { out(webpush.generateVAPIDKeys()); process.exit(0) }

if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) fail('engine/.env needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) fail(error.message)
  return data
}

type Line = { product_id: string; count: number; for_item?: string | null }

/** Ordering online: AH and Picnic take orders until the evening before, so a delivery counts as missed only once
 *  the day before it has passed without an order. ("Ander menu" keeps its own 2-day rule: new_menu_state.) */
const ORDER_LEAD_DAYS = 1
const LOCK_MS = 60 * 60_000   // an app-check run holding the work for longer than this is considered dead

/** Households the planner may plan for. */
async function approved(): Promise<string[]> {
  return (await must(db.from('planner_access').select('household_id'))).map((r) => r.household_id)
}

/** Web push to every phone of a household; dead subscriptions are removed. */
const PUSH_TITLE = 40, PUSH_BODY = 90
async function push(hh: string, title: string, body: string, o: { tag?: string; url?: string; urgent?: boolean } = {}) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) fail('engine/.env needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY')
  webpush.setVapidDetails(env.VAPID_SUBJECT ?? 'mailto:menu-app@example.invalid', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
  const payload = JSON.stringify({ title, body, tag: o.tag, url: o.url ?? '#/', urgent: !!o.urgent })
  // Kept for the app's bell too (messages), so a notification can be read back after it is gone from the phone.
  await must(db.from('messages').insert({ household_id: hh, title, body, url: o.url ?? '#/' }).select('id'))
  await must(db.from('messages').delete().eq('household_id', hh).lt('created_at', new Date(Date.now() - 30 * 864e5).toISOString()).select('id'))
  const subs = await must(db.from('push_subscriptions').select('*').eq('household_id', hh))
  let sent = 0, removed = 0, held = 0
  for (const s of subs) {
    // Quiet at night (the phone's own setting): held, and sent at 07:00 by flushHeld.
    if (s.quiet_night && night()) {
      await must(db.from('push_subscriptions').update({ held: s.held + 1, held_payload: payload }).eq('id', s.id).select('id'))
      held++
      continue
    }
    if (await sendTo(s, payload, !!o.urgent)) sent++; else removed++
  }
  return { phones: subs.length, sent, held, removed }
}

/** 23:00-07:00 on this PC (Dutch time): phones with "Stil 's nachts" get nothing then. */
const night = () => { const h = new Date().getHours(); return h >= 23 || h < 7 }

/** Sends one notification; false when the phone is gone (its subscription is then removed). */
async function sendTo(s: { id: string; endpoint: string; p256dh: string; auth: string }, payload: string, urgent = false) {
  try {
    await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: urgent ? 'high' : 'normal' })
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode
    if (code === 404 || code === 410) { await db.from('push_subscriptions').delete().eq('id', s.id); return false }
    console.error(`push failed (${code}): ${(e as Error).message}`)
  }
  return true
}

/** From 07:00: what was held at night goes out, one notification per phone (the last one, or "N nieuwe meldingen"). */
async function flushHeld() {
  if (night()) return 0
  const subs = await must(db.from('push_subscriptions').select('*').gt('held', 0))
  if (!subs.length) return 0
  webpush.setVapidDetails(env.VAPID_SUBJECT ?? 'mailto:menu-app@example.invalid', env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!)
  for (const s of subs) {
    const payload = s.held === 1 && s.held_payload ? s.held_payload
      : JSON.stringify({ title: `${s.held} nieuwe meldingen`, body: 'Van vannacht. Tik om ze te lezen.', tag: 'night', url: '#/messages' })
    await must(db.from('push_subscriptions').update({ held: 0, held_payload: null }).eq('id', s.id).select('id'))
    await sendTo(s, payload)
  }
  return subs.length
}

/** Order reminders without AI, from 10:00 local time: once per delivery that comes within 3 days, is not ordered,
 *  and has a basket at the household's store. Three days ahead leaves time to pick a good slot in the store's app
 *  (and the menu can still be changed: "Ander menu" works up to 2 days before a delivery). Returns how many went out. */
async function remindDue() {
  if (new Date().getHours() < 10) return 0
  const local = (ms: number) => new Date(ms).toLocaleDateString('sv-SE')   // YYYY-MM-DD on this PC
  const ok = await approved()
  const hs = await must(db.from('households').select('id, store').in('id', ok).not('store', 'is', null))
  const ds = await must(db.from('deliveries').select('id, household_id, delivers_on, totals')
    .gte('delivers_on', local(Date.now() + 864e5)).lte('delivers_on', local(Date.now() + 3 * 864e5)).is('reminded_at', null)
    .in('household_id', hs.map((h) => h.id)).not('status', 'in', '(ordered,skipped)'))
  let reminded = 0
  for (const d of ds) {
    const store = hs.find((h) => h.id === d.household_id)!.store as 'ah' | 'picnic'
    const t = (d.totals as Record<string, { items: number; total: number }> | null)?.[store]
    if (!t?.items) continue
    const day = new Date(d.delivers_on + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
    await push(d.household_id, 'Bestel je boodschappen',
      `Voor ${day}: ${t.items} producten, €${(t.total / 100).toFixed(2).replace('.', ',')}.`,
      { tag: 'order', url: '#/shopping', urgent: true })
    await must(db.from('deliveries').update({ reminded_at: new Date().toISOString() }).eq('id', d.id).select('id'))
    reminded++
  }
  return reminded
}

/** What the app shows must hold together. Problems, in plain English, per approved household:
 *  meals without a recipe or photo, days from tomorrow that no shopping day buys for, shopping days without covers. */
async function checkData() {
  const ok = await approved()
  const local = (ms: number) => new Date(ms).toLocaleDateString('sv-SE')
  const tomorrow = local(Date.now() + 864e5)
  const hs = await must(db.from('households').select('id, name').in('id', ok))
  const plans = await must(db.from('plans').select('id, household_id').in('household_id', ok).neq('status', 'archived'))
  const days = plans.length ? await must(db.from('plan_days').select('plan_id, day, breakfast, lunch, dinner, away').in('plan_id', plans.map((p) => p.id)).gte('day', tomorrow).order('day')) : []
  const recipes = await must(db.from('recipes').select('slug, household_id, photo_path'))
  const ds = await must(db.from('deliveries').select('household_id, delivers_on, covers_from, covers_to, status').in('household_id', ok).gte('delivers_on', local(Date.now() - 7 * 864e5)).neq('status', 'skipped'))
  const problems: string[] = []
  for (const h of hs) {
    const mine = days.filter((d) => plans.find((p) => p.id === d.plan_id)?.household_id === h.id)
    const noRecipe = new Set<string>(), noPhoto = new Set<string>(), uncovered: string[] = []
    for (const d of mine) {
      for (const s of ['breakfast', 'lunch', 'dinner'] as const) {
        const m = d[s] as { recipe?: string; title?: string } | null
        if (!m) continue
        const r = m.recipe && (recipes.find((x) => x.slug === m.recipe && x.household_id === h.id) ?? recipes.find((x) => x.slug === m.recipe && !x.household_id))
        if (!r) noRecipe.add(m.recipe ?? m.title ?? '?'); else if (!r.photo_path) noPhoto.add(m.recipe!)
      }
      if (!d.away && d.dinner && !ds.some((x) => x.household_id === h.id && x.covers_from && x.covers_to && x.covers_from <= d.day && x.covers_to >= d.day)) uncovered.push(d.day)
    }
    const noCovers = ds.filter((x) => x.household_id === h.id && x.delivers_on >= tomorrow && (!x.covers_from || !x.covers_to)).map((x) => x.delivers_on)
    if (noRecipe.size) problems.push(`${h.name}: meals without a recipe in the app (no photo, no steps): ${[...noRecipe].join(', ')}`)
    if (noPhoto.size) problems.push(`${h.name}: dishes without a photo: ${[...noPhoto].join(', ')}`)
    if (uncovered.length) problems.push(`${h.name}: no shopping day buys for ${uncovered[0]}${uncovered.length > 1 ? ` .. ${uncovered[uncovered.length - 1]} (${uncovered.length} days)` : ''}`)
    if (noCovers.length) problems.push(`${h.name}: shopping days without covers_from/covers_to: ${noCovers.join(', ')}`)
  }
  return problems
}

type Progress = { household_done: boolean; ready: boolean; changed_at: string | null
  people: { name: string; user_id: string | null; role: string; done: boolean; invited: boolean }[] }
async function progressOf(hh: string): Promise<Progress> {
  return await must(db.rpc('profile_progress_of', { h: hh }))
}

/** Profiles the planner should (re)read. The first read waits until the profile is ready (household part and every
 *  member's own part done, nobody invited still to join, or the owner chose "maak het menu nu"); after that, every
 *  part someone finishes is read as it comes. */
async function toReview(ok: string[]) {
  const rows = await must(db.from('profiles').select('household_id, reviewed_at, questions').in('household_id', ok))
  const out = []
  for (const r of rows) {
    const p = await progressOf(r.household_id)
    if (!p.household_done || !p.changed_at) continue
    if (r.reviewed_at ? Date.parse(p.changed_at) > Date.parse(r.reviewed_at) : p.ready)
      out.push({ ...r, waiting_for: p.people.filter((x) => !x.done).map((x) => x.name) })
  }
  return out
}

/** Deliveries whose order window passed without an order (online households only). With days left to buy for, the
 *  order moves to the first date that can still be ordered (`move_to`) and covers only the days from there: the
 *  planner makes that list (app check part B0). With less than two days left, the delivery is skipped here, without AI. */
async function missedOrders() {
  const local = (ms: number) => new Date(ms).toLocaleDateString('sv-SE')
  const today = local(Date.now()), moveTo = local(Date.now() + ORDER_LEAD_DAYS * 864e5)
  const ok = await approved()
  const hs = await must(db.from('households').select('id, name, store').in('id', ok).not('store', 'is', null))
  const ds = await must(db.from('deliveries').select('id, household_id, delivers_on, covers_from, covers_to')
    .in('household_id', hs.map((h) => h.id)).not('status', 'in', '(ordered,skipped)')
    .gte('delivers_on', today).lt('delivers_on', moveTo))
  const missed: Record<string, unknown>[] = []
  for (const d of ds) {
    const name = hs.find((h) => h.id === d.household_id)!.name
    const day = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
    // Less than two days left to buy for: not worth a delivery (and its fee); they shop for those days themselves.
    if (!d.covers_to || d.covers_to <= moveTo) {
      await must(db.from('deliveries').update({ status: 'skipped' }).eq('id', d.id).select('id'))
      await push(d.household_id, `Bezorging ${day(d.delivers_on)} niet besteld`,
        'Daarvoor is het nu te laat om te bestellen. Doe de boodschappen voor die dagen zelf. Wel besteld? Laat het ons weten met een notitie.', { tag: 'order', url: '#/shopping' })
      continue
    }
    missed.push({ delivery_id: d.id, household_id: d.household_id, name, delivers_on: d.delivers_on, covers_from: d.covers_from, covers_to: d.covers_to, move_to: moveTo })
  }
  return missed
}

/** Deliveries still to order with an empty basket for a store (`empty`), so switching store always finds one. */
async function toFill() {
  const ok = await approved()
  const today = new Date().toISOString().slice(0, 10)
  const ds = await must(db.from('deliveries').select('id, household_id, delivers_on, covers_from, covers_to, shopping')
    .in('household_id', ok).gte('delivers_on', today).not('status', 'in', '(ordered,skipped)').order('delivers_on'))
  const items = await must(db.from('delivery_items').select('delivery_id, store').in('delivery_id', ds.map((d) => d.id)).is('supply_id', null))
  const hs = await must(db.from('households').select('id, store').in('id', ok))
  // AH is always filled (it also sorts the self-shopping list into store sections); Picnic only for households that
  // shop at Picnic: its catalogue misses much, so filling it for everyone kept coming back here every hour. A household
  // that switches to Picnic shows up here at once and gets its Picnic baskets then.
  return ds.filter((d) => (d.shopping ?? []).some((l: ShopLine) => !isSupply(l))).map((d) => {
    const store = hs.find((h) => h.id === d.household_id)?.store ?? null
    const need = store === 'picnic' ? ['ah', 'picnic'] : ['ah']
    return { ...d, store, empty: need.filter((st) => !items.some((x) => x.delivery_id === d.id && x.store === st)) }
  }).filter((d) => d.empty.length)
}

/** Self-shopping lists (household without a store) with lines that have no alternatives yet: "Niet verkrijgbaar?"
 *  in the store answers instantly only from `alt`/`alt2` written beforehand. */
async function toAlt() {
  const ok = await approved()
  const today = new Date().toISOString().slice(0, 10)
  const hs = await must(db.from('households').select('id').in('id', ok).is('store', null))
  if (!hs.length) return []
  const ds = await must(db.from('deliveries').select('id, household_id, delivers_on, shopping').in('household_id', hs.map((h) => h.id))
    .gte('delivers_on', today).not('status', 'in', '(ordered,skipped)').order('delivers_on'))
  return ds.map((d) => ({ ...d, lacking: ((d.shopping ?? []) as { alt?: string; supply?: string }[]).filter((l) => !l.alt && !l.supply).length }))
    .filter((d) => d.lacking)
}

/** "Niet thuis eten" is a switch in the app (set_day_away): the planner writes every list as with everyone home,
 *  and apply_away takes the parts for days away off the list and the baskets (and puts them back). */
type ShopLine = { item: string; count: number; full?: number; days?: Record<string, number>; [k: string]: unknown }
/** Lines as the planner writes them: count = with everyone home (its `full`), no stale `full` kept. */
function asFull(lines: ShopLine[]): ShopLine[] {
  return lines.map((l) => {
    const { full, ...rest } = l
    return l.days ? { ...rest, count: full ?? l.count, full: full ?? l.count } : rest as ShopLine
  })
}
/** Household supplies (Voorraad) on a list: the app puts them there and takes them off (sync_supplies). */
const isSupply = (l: { supply?: unknown }) => !!l.supply
async function syncSupplies(hh: string) {
  await must(db.rpc('sync_supplies', { p_household: hh }))
}
async function applyAway(deliveryId: string) {
  await must(db.rpc('apply_away', { p_delivery: deliveryId }))
}
/** Guests for dinner per day from today (the menu's "Iets extra?"): apply_away scales that dinner's lines by them. */
async function guestDays(hh: string): Promise<Record<string, number>> {
  const plans = await must(db.from('plans').select('id').eq('household_id', hh).neq('status', 'archived'))
  if (!plans.length) return {}
  const rows = await must(db.from('plan_days').select('day, guests').in('plan_id', plans.map((p) => p.id)).gt('guests', 0)
    .gte('day', new Date().toLocaleDateString('sv-SE')))
  return Object.fromEntries(rows.map((r) => [r.day as string, r.guests as number]))
}
/** The household's days away from tomorrow on (the menu's "Niet thuis eten"). */
async function awayDays(hh: string) {
  const plans = await must(db.from('plans').select('id').eq('household_id', hh).neq('status', 'archived'))
  if (!plans.length) return []
  const rows = await must(db.from('plan_days').select('day').in('plan_id', plans.map((p) => p.id)).eq('away', true)
    .gte('day', new Date().toLocaleDateString('sv-SE')).order('day'))
  return [...new Set(rows.map((r) => r.day as string))]
}

/** Lists the planner hasn't tagged yet (no line says which dinners it is for), so "Niet thuis eten" can't take
 *  anything off them; and days from today without a dinner (every day gets one, also days away: the switch hides it). */
async function toTag(ok: string[]) {
  const today = new Date().toLocaleDateString('sv-SE')
  const ds = await must(db.from('deliveries').select('id, household_id, delivers_on, covers_from, covers_to, shopping')
    .in('household_id', ok).gte('delivers_on', today).not('status', 'in', '(ordered,skipped)').not('covers_from', 'is', null).order('delivers_on'))
  return ds.filter((d) => (d.shopping as ShopLine[] ?? []).some((l) => !isSupply(l)) && !(d.shopping as ShopLine[]).some((l) => l.days))
}
async function noDinner(ok: string[]) {
  const today = new Date().toLocaleDateString('sv-SE')
  const plans = await must(db.from('plans').select('id, household_id').in('household_id', ok).neq('status', 'archived'))
  if (!plans.length) return []
  const days = await must(db.from('plan_days').select('plan_id, day, dinner').in('plan_id', plans.map((p) => p.id)).gte('day', today).order('day'))
  // Only plans that do have dinners (a household that chose no dinner at all has none on purpose).
  const withDinner = new Set(days.filter((d) => d.dinner).map((d) => d.plan_id))
  const out = new Map<string, string[]>()
  for (const d of days) if (!d.dinner && withDinner.has(d.plan_id)) {
    const hh = plans.find((p) => p.id === d.plan_id)!.household_id
    out.set(hh, [...(out.get(hh) ?? []), d.day])
  }
  return [...out].map(([household_id, ds]) => ({ household_id, days: ds }))
}

/** Replaces one store's basket of a delivery and stores its totals (Bonus as on delivery day). */
async function fillDelivery(id: string, store: 'ah' | 'picnic', lines: Line[]) {
  const d = await must(db.from('deliveries').select('id, status, delivers_on, totals').eq('id', id).single())
  if (d.status === 'ordered') fail('this delivery is already ordered')
  const merged = new Map<string, Line>()
  for (const l of lines) {
    const pid = String(l.product_id)
    const prev = merged.get(pid)
    merged.set(pid, { product_id: pid, count: (prev?.count ?? 0) + l.count, for_item: [prev?.for_item, l.for_item].filter(Boolean).join(' | ') || null })
  }
  const rows = [...merged.values()].map((l) => ({ delivery_id: id, store, product_id: l.product_id, count: Math.min(l.count, 50),
    planned: Math.min(l.count, 50), full_count: Math.min(l.count, 50), for_item: l.for_item }))
  // Household supplies (Voorraad) on this delivery stay: they are the app's, not the planner's.
  const supplyRows = await must(db.from('delivery_items').select('product_id, count').eq('delivery_id', id).eq('store', store).not('supply_id', 'is', null))
  const food = rows.filter((r) => !supplyRows.some((x) => x.product_id === r.product_id))
  const all = [...food, ...supplyRows]
  const products = await must(db.from('products').select('id, price_cents, was_cents, bonus_until, offer').eq('store', store).in('id', all.map((r) => r.product_id)))
  const unknown = food.filter((r) => !products.some((p) => p.id === r.product_id)).map((r) => r.product_id)
  if (unknown.length) fail(`not in the ${store} catalogue: ${unknown.join(', ')}`)
  await must(db.from('delivery_items').delete().eq('delivery_id', id).eq('store', store).is('supply_id', null).select('product_id'))
  if (food.length) await must(db.from('delivery_items').insert(food).select('product_id'))
  const items = all.reduce((n, r) => n + r.count, 0)
  const total = all.reduce((n, r) => n + lineTotal(products.find((p) => p.id === r.product_id)!, r.count, d.delivers_on), 0)
  const totals = { ...(d.totals ?? {}), [store]: { items, total } }
  await must(db.from('deliveries').update({ totals, status: 'filled', updated_at: new Date().toISOString() }).eq('id', id).select('id'))
  // Filled as with everyone home (the basket lines' for_item); then the days away come off.
  await applyAway(id)
  const after = await must(db.from('deliveries').select('totals').eq('id', id).single())
  return { ok: true, store, products: rows.length, items, total_cents: total, after_days_away: after.totals?.[store] }
}

async function main() {
  switch (cmd) {
    case 'households': {
      const ok = new Set((await must(db.from('planner_access').select('household_id'))).map((r) => r.household_id))
      const hs = (await must(db.from('households').select('id, name, store, picnic_linked, deliveries, created_at'))).filter((h) => ok.has(h.id))
      const profiles = await must(db.from('profiles').select('household_id, updated_at, profile_md'))
      const notes = await must(db.from('notes').select('household_id').eq('status', 'open'))
      const plans = await must(db.from('plans').select('household_id, ends_on').neq('status', 'archived'))
      out(hs.map((h) => {
        const p = profiles.find((x) => x.household_id === h.id)
        const ends = plans.filter((x) => x.household_id === h.id).map((x) => x.ends_on).sort().pop() ?? null
        return { ...h, profile_updated_at: p?.updated_at, has_profile_md: !!p?.profile_md, plan_ends_on: ends,
          open_notes: notes.filter((n) => n.household_id === h.id).length }
      }))
      break
    }
    case 'pending': {
      const ok = new Set((await must(db.from('planner_access').select('household_id'))).map((r) => r.household_id))
      const hs = await must(db.from('households').select('id, name, created_at'))
      const members = await must(db.from('household_members').select('household_id, display_name'))
      out(hs.filter((h) => !ok.has(h.id)).map((h) => ({ ...h, members: members.filter((m) => m.household_id === h.id).map((m) => m.display_name) })))
      break
    }
    case 'approve': {
      await must(db.from('planner_access').upsert({ household_id: args[0], note: args.slice(1).join(' ') || null }).select('household_id'))
      // people the owner listed with an email before approval: invite them now
      const prof = await must(db.from('profiles').select('answers').eq('household_id', args[0]).maybeSingle())
      const owner = await must(db.from('household_members').select('user_id').eq('household_id', args[0]).eq('role', 'owner').limit(1).maybeSingle())
      const invited: string[] = []
      for (const p of ((prof?.answers as { people?: { name: string; email?: string; me?: boolean }[] })?.people ?? [])) {
        const email = p.email?.trim().toLowerCase()
        if (p.me || !email || !owner) continue
        await must(db.from('signup_allowlist').upsert({ email, note: 'invited by email' }, { ignoreDuplicates: true }).select('email'))
        const open = await must(db.from('invites').select('code').eq('household_id', args[0]).eq('email', email).is('used_by', null).limit(1))
        if (!open.length) await must(db.from('invites').insert({ household_id: args[0], created_by: owner.user_id, email, display_name: p.name || null,
          expires_at: new Date(Date.now() + 60 * 864e5).toISOString() }).select('code'))
        invited.push(email)
      }
      out({ ok: true, invited })
      break
    }
    case 'allow-email':
      await must(db.from('signup_allowlist').upsert({ email: args[0].trim().toLowerCase(), note: args.slice(1).join(' ') || null }).select('email'))
      out({ ok: true })
      break
    case 'allowed':
      out(await must(db.from('signup_allowlist').select('*').order('added_at')))
      break
    case 'profile': {   // answers.store is always the household's current store (households.store; 'self' = no store)
      // When the planner read it: profile-review marks the profile reviewed as of then, so an edit made while it was
      // still writing its letter isn't marked as read (the next check reads the profile again).
      writeFileSync(join(here, `.profile-read-${args[0]}`), new Date().toISOString())
      const p = await must(db.from('profiles').select('*').eq('household_id', args[0]).single())
      const h = await must(db.from('households').select('store, picnic_linked').eq('id', args[0]).single())
      // Everyone's own part (goal, what they don't eat, breakfast/lunch, taste picks): members[].answers. answers.people
      // are the people without an account of their own, answered by the owner.
      const progress = await progressOf(args[0])
      const mine = await must(db.from('person_answers').select('user_id, answers, completed_at').eq('household_id', args[0]))
      const members = progress.people.map((m) => ({ name: m.name, role: m.role, invited: m.invited || undefined, done: m.done,
        answers: mine.find((x) => x.user_id === m.user_id)?.answers ?? {} }))
      out({ ...p, store: h.store ?? 'self', picnic_linked: h.picnic_linked, ready: progress.ready, members,
        answers: p.answers && { ...p.answers, store: h.store ?? 'self', picnic: h.store === 'picnic' } })
      break
    }
    case 'to-review':
      out(await toReview(await approved()))
      break
    case 'profile-review': {
      const cur = await must(db.from('profiles').select('questions').eq('household_id', args[0]).single())
      const answered = ((cur.questions ?? []) as { q: string; a?: string }[]).filter((q) => q.a)
      const asked = args[2] ? (readJson(args[2]) as string[]).map((q) => ({ q })) : []
      // Reviewed as of when `profile` was read (not now, and updated_at stays: it is when they last changed it).
      const readFile = join(here, `.profile-read-${args[0]}`)
      const read = existsSync(readFile) ? readFileSync(readFile, 'utf8').trim() : ''
      const reviewedAt = read && Date.now() - Date.parse(read) < 3600_000 ? read : new Date().toISOString()
      await must(db.from('profiles').update({ profile_md: readFileSync(args[1], 'utf8'), questions: [...answered, ...asked],
        reviewed_at: reviewedAt }).eq('household_id', args[0]).select('household_id'))
      out({ ok: true, questions: asked.length })
      break
    }
    case 'profile-md':
      await must(db.from('profiles').update({ profile_md: readFileSync(args[1], 'utf8') }).eq('household_id', args[0]).select('household_id'))
      out({ ok: true })
      break
    case 'notes': {
      const notes = await must(db.from('notes').select('*').eq('household_id', args[0]).eq('status', 'open').order('created_at'))
      const members = await must(db.from('household_members').select('user_id, display_name').eq('household_id', args[0]))
      out(notes.map((n) => ({ ...n, author_name: members.find((m) => m.user_id === n.author)?.display_name })))
      break
    }
    case 'reply':
      await must(db.from('notes').update({ status: 'done', reply: args.slice(1).join(' '), handled_at: new Date().toISOString() }).eq('id', args[0]).select('id'))
      out({ ok: true })
      break
    case 'status': {
      const s = readJson(args[1])
      let delivery_id: string | null = null
      if (s.delivers_on) {
        const d = await must(db.from('deliveries').select('id').eq('household_id', args[0]).eq('delivers_on', s.delivers_on).maybeSingle())
        delivery_id = d?.id ?? null
      }
      await must(db.from('household_status').upsert({ household_id: args[0], state: s.state, headline: s.headline, detail: s.detail ?? '',
        delivery_id, updated_at: new Date().toISOString() }).select('household_id'))
      out({ ok: true, delivery_id })
      break
    }
    case 'delivery': {
      const d = readJson(args[1])
      // covers_from/covers_to say which days' meals it buys for: the menu, "Ander menu" and swaps depend on them.
      if (!d.covers_from || !d.covers_to) fail('delivery refused: covers_from and covers_to (first and last day it buys for) are required')
      const was = await must(db.from('deliveries').select('status').eq('household_id', args[0]).eq('delivers_on', d.delivers_on))
      if (was[0]?.status === 'ordered') fail('delivery refused: the household already ordered this one')
      if (Array.isArray(d.shopping)) {
        // The household's own supplies on this delivery stay as the app put them.
        const cur = await must(db.from('deliveries').select('shopping').eq('household_id', args[0]).eq('delivers_on', d.delivers_on))
        d.shopping = [...asFull(d.shopping.filter((l: ShopLine) => !isSupply(l))), ...((cur[0]?.shopping ?? []) as ShopLine[]).filter(isSupply)]
      }
      const row = await must(db.from('deliveries').upsert({ ...d, household_id: args[0], updated_at: new Date().toISOString() },
        { onConflict: 'household_id,delivers_on' }).select('id').single())
      await applyAway(row.id)
      await syncSupplies(args[0])
      out(row)
      break
    }
    case 'set-alts': {   // <delivery id> <file.json> {"<item exactly>": ["<alt>", "<alt2>"]}: alternatives, ticks kept
      const d = await must(db.from('deliveries').select('shopping').eq('id', args[0]).single())
      const alts = readJson(args[1]) as Record<string, string[]>
      const list = (d.shopping ?? []) as { item: string; alt?: string; alt2?: string }[]
      const unknown = Object.keys(alts).filter((k) => !list.some((l) => l.item === k))
      const shopping = list.map((l) => (alts[l.item]?.[0] ? { ...l, alt: alts[l.item][0], ...(alts[l.item][1] ? { alt2: alts[l.item][1] } : {}) } : l))
      await must(db.from('deliveries').update({ shopping, updated_at: new Date().toISOString() }).eq('id', args[0]).select('id'))
      out({ ok: true, set: Object.keys(alts).length - unknown.length, unknown, still_without: shopping.filter((l) => !l.alt).map((l) => l.item) })
      break
    }
    case 'set-alt': {   // <delivery id> <item exactly as on the list> <alternative>: one line's alternative, ticks kept
      const d = await must(db.from('deliveries').select('shopping').eq('id', args[0]).single())
      const list = (d.shopping ?? []) as { item: string; alt?: string }[]
      if (!list.some((l) => l.item === args[1])) fail(`no line "${args[1]}" on that list`)
      const shopping = list.map((l) => (l.item === args[1] ? { ...l, alt: args[2], alt2: undefined, missing: true } : l))
      await must(db.from('deliveries').update({ shopping, updated_at: new Date().toISOString() }).eq('id', args[0]).select('id'))
      out({ ok: true })
      break
    }
    case 'skip-delivery': {   // a delivery that won't happen (moved or not ordered); never an ordered one
      const d = await must(db.from('deliveries').select('status').eq('id', args[0]).single())
      if (d.status === 'ordered') fail('this delivery is already ordered')
      await must(db.from('deliveries').update({ status: 'skipped' }).eq('id', args[0]).select('id'))
      out({ ok: true })
      break
    }
    case 'deliveries': {   // lists as with everyone home (what to copy into a new list); `away` = the days off
      const ds = await must(db.from('deliveries').select('*').eq('household_id', args[0]).gte('delivers_on', new Date(Date.now() - 864e5).toISOString().slice(0, 10)).order('delivers_on'))
      // Without the household's supplies (Voorraad): those are the app's, the planner leaves them alone.
      out({ away: await awayDays(args[0]), guests: await guestDays(args[0]), deliveries: ds.map((d) => ({ ...d, shopping: asFull((d.shopping ?? []).filter((l: ShopLine) => !isSupply(l))) })) })
      break
    }
    case 'set-days': {   // <delivery id> <file.json> {"<item exactly>": {"<day>": n}}: which dinners a line is for
      const d = await must(db.from('deliveries').select('shopping, status').eq('id', args[0]).single())
      if (d.status === 'ordered') fail('this delivery is already ordered')
      const tags = readJson(args[1]) as Record<string, Record<string, number>>
      const list = asFull((d.shopping ?? []) as ShopLine[])
      const unknown = Object.keys(tags).filter((k) => !list.some((l) => l.item === k))
      const shopping = list.map((l) => (tags[l.item] ? { ...l, days: tags[l.item], full: l.full ?? l.count } : l))
      await must(db.from('deliveries').update({ shopping, updated_at: new Date().toISOString() }).eq('id', args[0]).select('id'))
      await applyAway(args[0])
      out({ ok: true, tagged: Object.keys(tags).length - unknown.length, unknown })
      break
    }
    case 'import-plan': {
      const hh = args[0]
      const p = readJson(args[1])
      // Every meal must point at a recipe in `recipe` (the app takes title, photo and steps from it). Checked before
      // anything is written: a meal without one shows no photo and no recipe in the app.
      const library = await must(db.from('recipes').select('slug, photo_path').or(`household_id.eq.${hh},household_id.is.null`))
      const known = new Set([...Object.keys(p.recipes ?? {}), ...library.map((r) => r.slug)])
      const bad: string[] = []
      for (const d of p.days as Record<string, any>[]) for (const s of ['breakfast', 'lunch', 'dinner']) {
        const m = d[s]
        if (!m) continue
        if (!m.recipe && m.slug) { m.recipe = m.slug; delete m.slug }
        if (!m.recipe) bad.push(`${d.day} ${s}: no "recipe"`)
        else if (!known.has(m.recipe)) bad.push(`${d.day} ${s}: recipe "${m.recipe}" not in the library (import-recipes first)`)
      }
      if (bad.length) fail(`import-plan refused, nothing written:\n${bad.join('\n')}`)
      // Days away are the household's switch in the menu: kept from the app, never from the file.
      const away = new Set(await awayDays(hh))
      const guests = await guestDays(hh)
      for (const d of p.days as Record<string, any>[]) { d.away = away.has(d.day); d.guests = guests[d.day] ?? 0 }
      const old = await must(db.from('plans').select('id').eq('household_id', hh).eq('starts_on', p.starts_on))
      if (old.length) await must(db.from('plans').delete().in('id', old.map((o) => o.id)).select('id'))
      const plan = await must(db.from('plans').insert({ household_id: hh, period_label: p.period_label, starts_on: p.starts_on,
        ends_on: p.ends_on, status: p.status ?? 'review', notes: p.notes ?? null }).select('id').single())
      await must(db.from('plan_days').insert(p.days.map((d: Record<string, unknown>) => ({ ...d, plan_id: plan.id }))).select('day'))
      const recipes = Object.entries(p.recipes ?? {}).map(([slug, r]) => ({ ...(r as object), slug, household_id: hh }))
      if (recipes.length) await must(db.from('recipes').upsert(recipes, { onConflict: 'household_id,slug' }).select('slug'))
      // Dishes still without a photo: make and upload them (food_images.py + upload-photo) before telling the household.
      const withPhoto = new Set(library.filter((r) => r.photo_path).map((r) => r.slug))
      const noPhoto = [...new Set((p.days as Record<string, any>[]).flatMap((d) => ['breakfast', 'lunch', 'dinner'].map((s) => d[s]?.recipe)))]
        .filter((s) => s && !withPhoto.has(s))
      out({ plan_id: plan.id, days: p.days.length, recipes: recipes.length, no_photo: noPhoto })
      break
    }
    case 'recipes': {   // the household's library: what exists, for which meals, with or without photo
      const rows = await must(db.from('recipes').select('slug, title, meals, photo_path').eq('household_id', args[0]).order('slug'))
      out(rows.map((r) => ({ slug: r.slug, title: r.title, meals: r.meals, photo: !!r.photo_path })))
      break
    }
    case 'recipe':
      out(await must(db.from('recipes').select('*').eq('household_id', args[0]).eq('slug', args[1]).single()))
      break
    case 'import-recipes': {   // {<slug>: {title, time_label, serves, ingredients, steps, kcal, protein_g, meals}}
      const keep = ['title', 'time_label', 'serves', 'ingredients', 'steps', 'kcal', 'protein_g', 'meals', 'base']
      const rows = Object.entries(readJson(args[1]) as Record<string, Record<string, unknown>>).map(([slug, r]) =>
        ({ slug, household_id: args[0], ...Object.fromEntries(keep.filter((k) => k in r).map((k) => [k, r[k]])) }))
      await must(db.from('recipes').upsert(rows, { onConflict: 'household_id,slug' }).select('slug'))
      out({ recipes: rows.length })
      break
    }
    case 'upload-photo': {
      const [owner, slug, file] = args
      const path = `${owner}/${slug}-${Date.now().toString(36)}${basename(file).match(/\.\w+$/)?.[0] ?? '.jpg'}`
      const { error } = await db.storage.from('photos').upload(path, readFileSync(file), { contentType: file.endsWith('.png') ? 'image/png' : 'image/jpeg', upsert: true })
      if (error) fail(error.message)
      const q = db.from('recipes').update({ photo_path: path }).eq('slug', slug)
      await must((owner === 'shared' ? q.is('household_id', null) : q.eq('household_id', owner)).select('slug'))
      out({ path })
      break
    }
    case 'push': {
      const [hh, title, body] = args
      // Phones cut long notifications off and the owner finds them too long: short title, one short line.
      if (title.length > PUSH_TITLE || body.length > PUSH_BODY)
        throw new Error(`push too long (title ${title.length}/${PUSH_TITLE}, body ${body.length}/${PUSH_BODY} characters): shorten it, the details belong in the app`)
      out(await push(hh, title, body, { tag: flag('tag'), url: flag('url'), urgent: args.includes('--urgent') }))
      break
    }
    case 'shops': {   // the watcher, every minute: prices, offers, comparisons and the weekly deals notification, when due
      out(await shopsTick(db, push, args.includes('--force')))
      break
    }
    case 'deals': {   // deals <hh> <YYYY-MM-DD>: food offers at the household's shops on the day that list is bought
      if (!args[0] || !/^\d{4}-\d{2}-\d{2}$/.test(args[1] ?? '')) fail('usage: deals <hh> <YYYY-MM-DD>')
      out(await dealsFor(db, args[0], args[1]))
      break
    }
    case 'folder': {   // folder vomar <folder-deze-week|folder-volgende-week>: its pages as images + printed text
      if (args[0] !== 'vomar' || !args[1]) fail('usage: folder vomar <folder-deze-week|folder-volgende-week>')
      out(await vomarFolder(args[1]))
      break
    }
    case 'import-offers': {   // import-offers <chain> <source> <file.json>: offers read from a folder (replaces that folder's)
      const [chain, source, file] = args
      if (!CHAINS.includes(chain as Chain) || !source || !file) fail('usage: import-offers <chain> <source> <file.json>')
      const list = readJson(file) as Record<string, unknown>[]
      const bad = list.filter((o) => !o.title || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.valid_from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.valid_to)))
      if (bad.length) fail(`import-offers refused, nothing written: ${bad.length} offers without title or valid_from/valid_to (YYYY-MM-DD)`)
      const keep = ['title', 'brand', 'detail', 'deal', 'price_cents', 'was_cents', 'valid_from', 'valid_to', 'link', 'image']
      await saveOffers(db, chain as Chain, source, list.map((o) => Object.fromEntries(keep.filter((k) => o[k] != null).map((k) => [k, o[k]]))) as never)
      folderRead(source)
      // The folder's page images are no longer needed.
      if (source.startsWith('vomar:')) rmSync(join(PLANNER_TMP, 'folders', `vomar-${source.slice(6)}`), { recursive: true, force: true })
      out({ ok: true, chain, source, offers: list.length })
      break
    }
    case 'todo': {   // the app check's first (and usually only) call: is there anything for the AI to do?
      const ok = await approved()
      const hs = await must(db.from('households').select('id, name').in('id', ok))
      const name = (id: string) => hs.find((h) => h.id === id)?.name ?? id
      const notes = await must(db.from('notes').select('household_id').eq('status', 'open').in('household_id', ok))
      const profiles = await must(db.from('profiles').select('household_id, reviewed_at').in('household_id', ok))
      const plans = await must(db.from('plans').select('household_id').neq('status', 'archived').in('household_id', ok))
      const review = await toReview(ok)
      const todo = {
        notes: [...new Set(notes.map((n) => n.household_id))].map((id) => ({ id, name: name(id), open: notes.filter((n) => n.household_id === id).length })),
        to_fill: (await toFill()).map((d) => ({ delivery_id: d.id, household_id: d.household_id, name: name(d.household_id), delivers_on: d.delivers_on, empty: d.empty })),
        to_review: review.map((r) => ({ id: r.household_id, name: name(r.household_id) })),
        to_alt: (await toAlt()).map((d) => ({ delivery_id: d.id, household_id: d.household_id, name: name(d.household_id), delivers_on: d.delivers_on, lacking: d.lacking })),
        missed: await missedOrders(),
        no_dinner: (await noDinner(ok)).map((x) => ({ ...x, name: name(x.household_id) })),
        to_tag: (await toTag(ok)).map((d) => ({ delivery_id: d.id, household_id: d.household_id, name: name(d.household_id), delivers_on: d.delivers_on })),
        // Vomar folders the shops job found and nobody has read yet (no AI needed for the other shops).
        folders: vomarToRead(),
        first_menu: profiles.filter((p) => p.reviewed_at && !review.some((r) => r.household_id === p.household_id)
          && !plans.some((x) => x.household_id === p.household_id))
          .map((p) => ({ id: p.household_id, name: name(p.household_id) })),
      }
      // Household supplies onto the right deliveries (deliveries come and go; no AI, just the database).
      for (const h of hs) await syncSupplies(h.id)
      const reminded = await remindDue()
      await flushHeld()
      const nothing = Object.values(todo).every((l) => !l.length)
      // `todo --peek`: only look (by hand); it takes no lock, so the watcher still picks the work up.
      if (args.includes('--peek')) { out({ reminded, ...todo, nothing_to_do: nothing, peek: true }); break }
      // The app check runs every 10 minutes: an earlier run that is still working owns the work.
      const lock = join(here, '.app-check.lock')
      const since = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) || 0 : 0
      if (!nothing && Date.now() - since < LOCK_MS) { out({ reminded, busy: true, nothing_to_do: true }); break }
      if (!nothing) writeFileSync(lock, String(Date.now()))
      // Let the app show that the planner is at work on a household that has no menu yet (the Menu page shows a loader).
      const working = [...todo.first_menu.map((x) => [x.id, 'planning', 'De planner maakt jullie eerste menu']),
        ...review.filter((r) => !r.reviewed_at).map((r) => [r.household_id, 'reading', 'De planner leest jullie profiel'])]
      for (const [id, state, headline] of working)
        await must(db.from('household_status').upsert({ household_id: id, state, headline, detail: '', delivery_id: null, updated_at: new Date().toISOString() }).select('household_id'))
      out({ reminded, ...todo, nothing_to_do: nothing })
      break
    }
    case 'alerts': {   // for the "Hello Klaver: problems" task: new problems from the watcher (shown once), and a silent watcher
      const file = join(here, 'alerts.jsonl')
      const lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : []
      if (lines.length) {
        appendFileSync(join(here, 'alerts.seen.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
        rmSync(file, { force: true })
      }
      // The watcher beats every 30 s, but not during a Claude run (up to 50 minutes): silent for 70 minutes = stopped.
      const beat = existsSync(join(here, 'watch.beat')) ? Number(readFileSync(join(here, 'watch.beat'), 'utf8')) : 0
      const hour = new Date().getHours()
      const silent = hour >= 8 && hour < 23 && Date.now() - beat > 70 * 60_000
      const problems = [...lines, ...(silent ? [{ kind: 'watcher', ok: false, text: `The watcher has been silent since ${beat ? new Date(beat).toLocaleString('nl-NL') : 'ever'}: it is not running. Start it with: Start-ScheduledTask -TaskName "Hello Klaver watcher"` }] : [])]
      // The app's data checked every time (reported each hour while it is wrong).
      for (const text of await checkData()) problems.push({ kind: 'data', ok: false, text })
      out({ problems, nothing_wrong: !problems.length })
      break
    }
    case 'check':   // the data check alone
      out(await checkData())
      break
    case 'done':   // the app check finished its work: the next run may take new work
      rmSync(join(here, '.app-check.lock'), { force: true })
      // The run is over: no more "the planner is working" loaders (a household still without a menu gets it again next run).
      await must(db.from('household_status').update({ state: 'idle', headline: '', updated_at: new Date().toISOString() }).in('state', ['planning', 'reading']).select('household_id'))
      out({ ok: true })
      break
    case 'remind':
      out({ reminded: await remindDue() })
      break
    case 'ah-search': {
      const res: Record<string, unknown[]> = {}
      for (const q of args) {
        const rows = await must(db.rpc('search_products', { p_store: 'ah', p_q: q, p_category: null, p_sub: null }))
        res[q] = (rows as Record<string, unknown>[]).filter((r) => r.orderable).slice(0, 15).map((r) => ({
          id: r.id, name: r.name, unit: r.unit, price: r.price_cents, unit_price: r.unit_price, offer: r.offer ?? undefined, category: r.category,
        }))
      }
      out(res)
      break
    }
    case 'fill-delivery': {
      const store = flag('store') ?? 'ah'
      if (store !== 'ah' && store !== 'picnic') fail('--store is ah or picnic')
      out(await fillDelivery(args[0], store, readJson(args[1])))
      break
    }
    case 'picnic-products': {   // the planner's Picnic catalog.json -> products (store 'picnic'), so Picnic baskets can show them
      const cat = readJson(args[0]) as Record<string, unknown>
      const now = new Date().toISOString()
      const rows = Object.entries(cat).filter(([k, v]) => !k.startsWith('_') && Array.isArray(v)).map(([, v]) => {
        const [id, price, name] = v as [string, number, string]
        return { store: 'picnic', id, name, price_cents: price, orderable: true, seen_at: now }
      })
      const unique = [...new Map(rows.map((r) => [r.id, r])).values()]
      await must(db.from('products').upsert(unique, { onConflict: 'store,id' }).select('id'))
      out({ ok: true, products: unique.length })
      break
    }
    case 'fill-picnic': {   // a delivery's Picnic basket straight from its shopping list (no searching: lines are Picnic products)
      const d = await must(db.from('deliveries').select('shopping').eq('id', args[0]).single())
      const known = await must(db.from('products').select('id, name').eq('store', 'picnic'))
      const lines = (asFull(d.shopping.filter((l: ShopLine) => !isSupply(l))) as (ShopLine & { product_id?: string })[]).map((l) => ({
        product_id: l.product_id ?? known.find((p) => p.name === l.item)?.id, count: l.count, for_item: l.item,
      }))
      const missing = lines.filter((l) => !l.product_id).map((l) => l.for_item)
      out({ ...(await fillDelivery(args[0], 'picnic', lines.filter((l) => l.product_id) as Line[])), not_found: missing })
      break
    }
    case 'to-fill':   // per delivery still to order: the stores whose basket is empty
      out(await toFill())
      break
    case 'files': {   // read-only, and only inside the meal-planner folder
      const root = resolve('C:/Users/Jimmy/Documents/meal-planner')
      const sub = args[0] && !args[0].startsWith('--') ? args[0] : '.'
      const dir = resolve(root, sub)
      if (dir !== root && !dir.startsWith(root + sep)) fail('only inside meal-planner')
      const find = flag('find')?.toLowerCase()
      const skip = new Set(['.venv', 'node_modules', '.git', 'img', '__pycache__'])
      const hits: string[] = []
      const walk = (d: string, depth: number) => {
        for (const name of readdirSync(d)) {
          if (skip.has(name)) continue
          const full = join(d, name)
          const rel = full.slice(root.length + 1).split(sep).join('/')
          const st = statSync(full)
          if (st.isDirectory()) { if (!find) hits.push(rel + '/'); if (depth < 3) walk(full, depth + 1); continue }
          if (!find) { hits.push(rel); continue }
          if (!/\.(md|json|txt|py)$/.test(name) || st.size > 2_000_000) continue
          readFileSync(full, 'utf8').split(/\r?\n/).forEach((line, i) => { if (line.toLowerCase().includes(find)) hits.push(`${rel}:${i + 1}: ${line.slice(0, 200)}`) })
        }
      }
      walk(dir, 0)
      console.log(hits.slice(0, 400).join('\n'))
      break
    }
    case 'delivery-items':
      out(await must(db.from('delivery_items').select('store, product_id, count, planned, for_item, product:products(name, unit, price_cents)').eq('delivery_id', args[0])))
      break
    case 'link-picnic': {
      const token = readFileSync(args[1], 'utf8').trim()
      await must(db.from('picnic_links').upsert({ household_id: args[0], auth_token: token }).select('household_id'))
      await must(db.from('households').update({ picnic_linked: true }).eq('id', args[0]).select('id'))
      out({ ok: true })
      break
    }
    case 'picnic-token': {
      const row = await must(db.from('picnic_links').select('auth_token').eq('household_id', args[0]).maybeSingle())
      if (!row) fail('no Picnic link for this household')
      process.stdout.write(row.auth_token)
      break
    }
    default:
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'))
      process.exit(cmd ? 1 : 0)
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)))
