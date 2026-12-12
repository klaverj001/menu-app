// The app watcher: keeps an eye on the Hello Klaver app from Jimmy's PC and starts Claude only when a household
// needs something. No AI while there is nothing to do: every 30 seconds it runs `cli.ts todo` (one quick database
// check that also sends due order reminders and takes the run lock when there is work). With work, it runs
// Claude Code headless (`claude -p`) with engine/app-check.md plus what todo found, then `cli.ts done`.
//
//   node C:/Users/Jimmy/Documents/menu-app/engine/watch.ts          (started at logon by Windows Task Scheduler)
//
// Claude gets a fixed set of tools (the engine, food photos, files under meal-planner) in dontAsk mode: anything
// else is refused rather than waiting for an approval nobody can give. Log: engine/watch.log.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const CLI = join(here, 'cli.ts')
const LOG = join(here, 'watch.log')
const CLAUDE = 'C:/Users/Jimmy/.local/bin/claude.exe'
const PLANNER = 'C:/Users/Jimmy/Documents/meal-planner'
const EVERY_MS = 30_000
const RUN_LIMIT_MS = 50 * 60_000   // a Claude run longer than this is stopped (the run lock lasts 60 minutes)
const TOOLS = [
  'Bash(node C:/Users/Jimmy/Documents/menu-app/engine/cli.ts *)',
  `Bash(${PLANNER}/.venv/Scripts/python.exe ${PLANNER}/food_images.py *)`,
  `Read(//${PLANNER}/**)`,
  'Edit(/**)',   // relative to the working folder (meal-planner); the //C:/... form is ignored for edits on Windows
]

function log(line: string) {
  try { if (statSync(LOG).size > 1_000_000) renameSync(LOG, LOG + '.old') } catch { /* no log yet */ }
  appendFileSync(LOG, `${new Date().toLocaleString('nl-NL')}  ${line}\n`)
}

// Heads-up for Jimmy when something goes wrong: a line in engine/alerts.jsonl, which the "Hello Klaver: problems"
// scheduled task in the Claude app reads (`cli.ts alerts`). At most once per kind of problem every 2 hours, and
// one "fixed" line when it works again.
const ALERTS = join(here, 'alerts.jsonl')
const ALERT_EVERY_MS = 2 * 3600_000
const alerted = new Map<string, number>()
function note(kind: string, ok: boolean, text: string) {
  appendFileSync(ALERTS, JSON.stringify({ at: new Date().toLocaleString('nl-NL'), kind, ok, text }) + '\n')
}
async function alert(kind: string, text: string) {
  log(`ALERT ${kind}: ${text}`)
  if (Date.now() - (alerted.get(kind) ?? 0) < ALERT_EVERY_MS) return
  alerted.set(kind, Date.now())
  note(kind, false, text)
}
async function recovered(kind: string, text: string) {
  if (!alerted.delete(kind)) return
  log(`OK again: ${kind}`)
  note(kind, true, text)
}

function engine(cmd: string, timeout = 60_000): any {
  const r = spawnSync(process.execPath, [CLI, cmd], { encoding: 'utf8', timeout })
  if (r.status !== 0) throw new Error(`${cmd}: exit ${r.status} ${r.signal ?? ''} ${r.error?.message ?? ''} ${(r.stderr || r.stdout || '').trim().slice(0, 300)}`)
  return r.stdout.trim() ? JSON.parse(r.stdout) : null
}

function runClaude(todo: unknown): Promise<void> {
  const prompt = `${readFileSync(join(here, 'app-check.md'), 'utf8')}\n\ntodo:\n${JSON.stringify(todo, null, 1)}\n`
  mkdirSync(join(PLANNER, 'tmp'), { recursive: true })
  return new Promise((done) => {
    const child = spawn(CLAUDE, ['-p', '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', ...TOOLS], { cwd: PLANNER, windowsHide: true })
    let out = ''
    child.stdout.on('data', (b) => { out += b })
    child.stderr.on('data', (b) => { out += b })
    let late = false
    const timer = setTimeout(() => { late = true; child.kill() }, RUN_LIMIT_MS)
    child.on('error', async (e) => {
      clearTimeout(timer)
      await alert('claude', `Claude could not start: ${e.message}`)
      done()
    })
    child.on('close', async (code) => {
      clearTimeout(timer)
      // --output-format json: {result, total_cost_usd, usage, num_turns, duration_ms}. The cost is what the run would
      // cost on the API; on Jimmy's subscription it is a measure of how much of the plan's usage it took.
      let text = out.trim(), size = ''
      try {
        const j = JSON.parse(text.slice(text.indexOf('{')))
        text = String(j.result ?? '').trim()
        const u = j.usage ?? {}
        const tokensIn = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
        size = ` [${Math.round((j.duration_ms ?? 0) / 60_000)} min, ${j.num_turns} turns, ${Math.round(tokensIn / 1000)}k in, ${Math.round((u.output_tokens ?? 0) / 1000)}k out, ~$${(j.total_cost_usd ?? 0).toFixed(2)} API-equivalent]`
      } catch { /* not JSON (an error before the run): keep the raw text */ }
      log(`Claude finished (${code})${size}: ${text.split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`)
      if (late) await alert('claude', `Claude took longer than ${RUN_LIMIT_MS / 60_000} minutes and was stopped. See engine/watch.log.`)
      else if (code !== 0) await alert('claude', `Claude stopped with an error (${code}): ${text.slice(-600) || 'no details'}. Expired login? See engine/watch.log.`)
      else await recovered('claude', 'Claude runs fine again.')
      const needs = text.match(/NEEDS JIMMY:([\s\S]*)$/)
      if (needs) await alert(`needs-${Date.now()}`, needs[1].trim().slice(0, 1500))
      done()
    })
    child.stdin.end(prompt)
  })
}

// Day and night: someone who fills in their profile at midnight sees it handled. Phones set to "Stil 's nachts" get
// the notifications at 07:00 (cli.ts push / flushHeld).
// Comparing shops (no AI, engine/shops.ts): prices, offers, comparisons and the Monday deals notification, each when
// due. Every other tick (a minute); a failure is logged, and a heads-up when it keeps failing.
let shopsTurn = 0, shopsFailures = 0
async function shops() {
  if (shopsTurn++ % 2) return
  try {
    const r = engine('shops', 300_000)
    if (r?.did?.length) log(`shops: ${r.did.join('; ')}`)
    if (r?.errors?.length) {
      log(`shops errors: ${r.errors.join('; ')}`)
      if (++shopsFailures === 30) await alert('shops', `Comparing shops keeps failing: ${r.errors.join('; ').slice(0, 500)}`)
    } else if (shopsFailures) { shopsFailures = 0; await recovered('shops', 'Comparing shops works again.') }
  } catch (e) {
    log(`shops error: ${(e as Error).message}`)
    if (++shopsFailures === 30) await alert('shops', `Comparing shops keeps failing: ${(e as Error).message.slice(0, 500)}`)
  }
}

async function tick() {
  await shops()
  const todo = engine('todo')
  if (todo?.reminded) log(`order reminders sent: ${todo.reminded}`)
  if (!todo || todo.nothing_to_do) return
  const what = ['notes', 'missed', 'no_dinner', 'to_fill', 'to_tag', 'to_alt', 'to_review', 'first_menu', 'folders'].filter((k) => todo[k]?.length).map((k) => `${k} ${todo[k].length}`).join(', ')
  log(`work: ${what}`)
  try { await runClaude(todo) } finally { engine('done') }
}

// `node watch.ts --once`: one check right now, then stop. It leaves the running watcher
// alone (no pid, no heartbeat); the run lock in `cli.ts todo` keeps the two from working at the same time.
if (process.argv.includes('--once')) {
  log('one check by hand (--once)')
  await tick()
  process.exit(0)
}

// One watcher at a time: the newest one writes its pid here, and an older copy that sees another pid quits.
// (Stopping the Windows task ends the hidden window, but not always the node process inside it.)
const PID = join(here, 'watch.pid')
writeFileSync(PID, String(process.pid))
const mine = () => { try { return readFileSync(PID, 'utf8').trim() === String(process.pid) } catch { return true } }

log(`watcher started (pid ${process.pid})`)
let failures = 0
for (;;) {
  if (!mine()) { log(`watcher ${process.pid} stops: a newer one took over`); process.exit(0) }
  writeFileSync(join(here, 'watch.beat'), String(Date.now()))   // heartbeat: `cli.ts alerts` reports a silent watcher
  try {
    await tick()
    if (failures) { failures = 0; await recovered('check', 'The app check works again.') }
  } catch (e) {
    const msg = (e as Error).message
    log(`error: ${msg}`)
    // One failed check can be a network blip; three in a row (1.5 minutes) is worth a heads-up.
    if (++failures === 3) await alert('check', `The app check keeps failing: ${msg.slice(0, 500)}`)
  }
  await new Promise((r) => setTimeout(r, EVERY_MS))
}
