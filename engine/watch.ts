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
const HOURS = [7, 23]              // only between 07:00 and 23:00 local time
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

function engine(cmd: string): any {
  const r = spawnSync(process.execPath, [CLI, cmd], { encoding: 'utf8', timeout: 60_000 })
  if (r.status !== 0) throw new Error(`${cmd}: exit ${r.status} ${r.signal ?? ''} ${r.error?.message ?? ''} ${(r.stderr || r.stdout || '').trim().slice(0, 300)}`)
  return r.stdout.trim() ? JSON.parse(r.stdout) : null
}

function runClaude(todo: unknown): Promise<void> {
  const prompt = `${readFileSync(join(here, 'app-check.md'), 'utf8')}\n\ntodo:\n${JSON.stringify(todo, null, 1)}\n`
  mkdirSync(join(PLANNER, 'tmp'), { recursive: true })
  return new Promise((done) => {
    const child = spawn(CLAUDE, ['-p', '--permission-mode', 'dontAsk', '--allowedTools', ...TOOLS], { cwd: PLANNER, windowsHide: true })
    let out = ''
    child.stdout.on('data', (b) => { out += b })
    child.stderr.on('data', (b) => { out += b })
    const timer = setTimeout(() => { log('Claude took too long: stopped'); child.kill() }, RUN_LIMIT_MS)
    child.on('error', (e) => { clearTimeout(timer); log(`Claude did not start: ${e.message}`); done() })
    child.on('close', (code) => {
      clearTimeout(timer)
      log(`Claude finished (${code}): ${out.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`)
      done()
    })
    child.stdin.end(prompt)
  })
}

async function tick() {
  const hour = new Date().getHours()
  if (hour < HOURS[0] || hour >= HOURS[1]) return
  const todo = engine('todo')
  if (todo?.reminded) log(`order reminders sent: ${todo.reminded}`)
  if (!todo || todo.nothing_to_do) return
  const what = ['notes', 'to_fill', 'to_review', 'first_menu'].filter((k) => todo[k]?.length).map((k) => `${k} ${todo[k].length}`).join(', ')
  log(`work: ${what}`)
  try { await runClaude(todo) } finally { engine('done') }
}

// One watcher at a time: the newest one writes its pid here, and an older copy that sees another pid quits.
// (Stopping the Windows task ends the hidden window, but not always the node process inside it.)
const PID = join(here, 'watch.pid')
writeFileSync(PID, String(process.pid))
const mine = () => { try { return readFileSync(PID, 'utf8').trim() === String(process.pid) } catch { return true } }

log(`watcher started (pid ${process.pid})`)
for (;;) {
  if (!mine()) { log(`watcher ${process.pid} stops: a newer one took over`); process.exit(0) }
  try { await tick() } catch (e) { log(`error: ${(e as Error).message}`) }
  await new Promise((r) => setTimeout(r, EVERY_MS))
}
