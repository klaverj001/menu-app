// Engine CLI: how the scheduled tasks on Jimmy's PC read and write the app.
// Runs with the service-role key (bypasses row-level security), so it lives only on that PC.
//
//   node C:/Users/Jimmy/Documents/menu-app/engine/cli.ts <command> [args]
//
// Commands (output is JSON unless stated):
//   households                              approved households + profile age, open notes, Picnic link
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
//   delivery <hh> <file.json>               upsert a delivery by date (see Delivery in src/lib/types.ts)
//   deliveries <hh>                         upcoming deliveries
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
//   link-picnic <hh> <token-file>           store a Picnic token for a household (engine only)
//   picnic-token <hh>                       print a household's Picnic token (for the Python cart scripts)

import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import * as webpush from 'web-push'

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

async function main() {
  switch (cmd) {
    case 'households': {
      const ok = new Set((await must(db.from('planner_access').select('household_id'))).map((r) => r.household_id))
      const hs = (await must(db.from('households').select('id, name, picnic_linked, deliveries, created_at'))).filter((h) => ok.has(h.id))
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
    case 'profile':
      out(await must(db.from('profiles').select('*').eq('household_id', args[0]).single()))
      break
    case 'to-review': {
      const ok = new Set((await must(db.from('planner_access').select('household_id'))).map((r) => r.household_id))
      const rows = await must(db.from('profiles').select('household_id, updated_at, reviewed_at, answers, questions'))
      out(rows.filter((r) => ok.has(r.household_id) && (r.answers as { completed_at?: string })?.completed_at
        && (!r.reviewed_at || r.updated_at > r.reviewed_at)))
      break
    }
    case 'profile-review': {
      const cur = await must(db.from('profiles').select('questions').eq('household_id', args[0]).single())
      const answered = ((cur.questions ?? []) as { q: string; a?: string }[]).filter((q) => q.a)
      const asked = args[2] ? (readJson(args[2]) as string[]).map((q) => ({ q })) : []
      const now = new Date().toISOString()
      await must(db.from('profiles').update({ profile_md: readFileSync(args[1], 'utf8'), questions: [...answered, ...asked],
        reviewed_at: now, updated_at: now }).eq('household_id', args[0]).select('household_id'))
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
      const row = await must(db.from('deliveries').upsert({ ...d, household_id: args[0], updated_at: new Date().toISOString() },
        { onConflict: 'household_id,delivers_on' }).select('id').single())
      out(row)
      break
    }
    case 'deliveries':
      out(await must(db.from('deliveries').select('*').eq('household_id', args[0]).gte('delivers_on', new Date(Date.now() - 864e5).toISOString().slice(0, 10)).order('delivers_on')))
      break
    case 'import-plan': {
      const hh = args[0]
      const p = readJson(args[1])
      const old = await must(db.from('plans').select('id').eq('household_id', hh).eq('starts_on', p.starts_on))
      if (old.length) await must(db.from('plans').delete().in('id', old.map((o) => o.id)).select('id'))
      const plan = await must(db.from('plans').insert({ household_id: hh, period_label: p.period_label, starts_on: p.starts_on,
        ends_on: p.ends_on, status: p.status ?? 'review', notes: p.notes ?? null }).select('id').single())
      await must(db.from('plan_days').insert(p.days.map((d: Record<string, unknown>) => ({ ...d, plan_id: plan.id }))).select('day'))
      const recipes = Object.entries(p.recipes ?? {}).map(([slug, r]) => ({ ...(r as object), slug, household_id: hh }))
      if (recipes.length) await must(db.from('recipes').upsert(recipes, { onConflict: 'household_id,slug' }).select('slug'))
      out({ plan_id: plan.id, days: p.days.length, recipes: recipes.length })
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
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) fail('engine/.env needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY')
      webpush.setVapidDetails(env.VAPID_SUBJECT ?? 'mailto:menu-app@example.invalid', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
      const [hh, title, body] = args
      const payload = JSON.stringify({ title, body, tag: flag('tag'), url: flag('url') ?? '#/', urgent: args.includes('--urgent') })
      const subs = await must(db.from('push_subscriptions').select('*').eq('household_id', hh))
      let sent = 0, removed = 0
      for (const s of subs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: args.includes('--urgent') ? 'high' : 'normal' })
          sent++
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode
          if (code === 404 || code === 410) { await db.from('push_subscriptions').delete().eq('id', s.id); removed++ }
          else console.error(`push failed (${code}): ${(e as Error).message}`)
        }
      }
      out({ phones: subs.length, sent, removed })
      break
    }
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
