// Runs the right-hand panel benchmark for two builds and records it in a
// manifest (0.7.5). perf/thinkpad-panel-bench.sh is the usual way in.
// The whole plan is written to manifest.json before the first run, so a cell
// that never ran is visible; each run updates its own entry. A failed run
// keeps its log, the rest go on, and the exit status is 1.
//
// Environment: A, B (built checkouts), RIG, OUT, N, PAGES, TABS, THEMES,
//   SIZE, SESSIONS (matched blocks, A B then B A), COLD (new processes per
//   build for the cold open), INPUTS, PLAY=1, OVERHEAD=0 (skip the untraced
//   run), RUNNER (another command for one cell as a JSON array, for the tests)
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MANIFEST_SCHEMA, MANIFEST_VERSION, summarise } from './panel-bench-summary.mjs'

const env = process.env
const here = path.dirname(fileURLToPath(import.meta.url))
const list = (v, d) => (v ?? d).split(/[\s,]+/).filter(Boolean)
const out = path.resolve(env.OUT ?? 'panel-bench')
const builds = {}
for (const b of ['A', 'B']) {
  const dir = env[b]
  if (!dir) continue
  const git = (...a) => spawnSync('git', ['-C', dir, ...a]).stdout?.toString().trim() || null
  let version = null
  try {
    version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version
  } catch {}
  const commit = git('rev-parse', 'HEAD')
  builds[b] = { dir, version, commit, label: `${version ?? '?'} @ ${commit?.slice(0, 9) ?? '?'}`, built: fs.existsSync(path.join(dir, 'out/main/index.js')) }
}

export function powerNow() {
  try {
    for (const f of fs.readdirSync('/sys/class/power_supply')) {
      const p = `/sys/class/power_supply/${f}/online`
      if (/^A(C|DP)/.test(f) && fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim() === '1' ? 'ac' : 'battery'
    }
  } catch {}
  return 'unknown'
}
const profileNow = () => spawnSync('powerprofilesctl', ['get']).stdout?.toString().trim() || null

const N = Number(env.N ?? 8)
const size = env.SIZE ?? '1920x1080'
const sessions = Number(env.SESSIONS ?? 3)
const cold = Number(env.COLD ?? 5)
const pages = list(env.PAGES, 'albums home album artist playlist')
const tabs = list(env.TABS, 'queue lyrics')
const themes = list(env.THEMES, 'glass liquid-glass')
const inputs = list(env.INPUTS, 'script pointer keyboard')
const play = env.PLAY === '1'
const power = powerNow()
const cells = []
const add = (c) => {
  const cell = { theme: '', page: '', tab: '', kind: 'warm', input: 'script', play, trace: true, power, size, n: N, session: 1, rep: 1, ...c }
  cell.id = [cell.build, cell.theme, cell.page, cell.tab, cell.kind, cell.input, cell.trace ? 'traced' : 'untraced', cell.power, cell.size, `s${cell.session}`, `r${cell.rep}`].join('-')
  cell.result = `results/${cell.id}.json`
  cell.log = `logs/${cell.id}.log`
  cell.status = 'planned'
  cells.push(cell)
}
for (let session = 1; session <= sessions; session++)
  for (const page of pages)
    for (const theme of themes)
      for (const tab of tabs)
        // Matched blocks: A B, then B A, and so on.
        for (const build of (session + pages.indexOf(page)) % 2 ? ['A', 'B'] : ['B', 'A']) add({ build, theme, page, tab, session })
for (let rep = 1; rep <= cold; rep++)
  for (const theme of themes)
    for (const tab of tabs)
      for (const build of rep % 2 ? ['A', 'B'] : ['B', 'A']) add({ build, theme, page: pages[0], tab, kind: 'cold', input: 'pointer', session: 1, rep })
for (const input of inputs.filter((i) => i !== 'script'))
  for (const theme of themes) for (const build of ['A', 'B']) add({ build, theme, page: pages[0], tab: tabs[0], input })
if (env.OVERHEAD !== '0') for (const theme of themes) for (const build of ['A', 'B']) add({ build, theme, page: pages[0], tab: tabs[0], trace: false })
const checks = ['A', 'B'].map((build) => ({ id: `reversals-${build}`, build, log: `logs/reversals-${build}.log`, status: 'planned' }))
const manifest = { schema: MANIFEST_SCHEMA, version: MANIFEST_VERSION, started: new Date().toISOString(), builds, power: { source: power, profile: profileNow() }, cells, checks }
fs.mkdirSync(path.join(out, 'results'), { recursive: true })
fs.mkdirSync(path.join(out, 'logs'), { recursive: true })
const save = () => fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1))
save()

const runner = env.RUNNER ? JSON.parse(env.RUNNER) : [process.execPath, path.join(here, 'panel-trace.mjs')]
const run = (entry, cmd, extra) => {
  const b = builds[entry.build]
  if (!b?.built && !env.RUNNER) {
    entry.status = 'build missing'
    save()
    return
  }
  const r = spawnSync(cmd[0], cmd.slice(1), {
    cwd: path.join(here, '..'),
    env: { ...env, ...extra, RIMELIGHT_APP: b?.dir ?? '', A: '', B: '' },
    maxBuffer: 1 << 28,
    timeout: Number(env.CELL_TIMEOUT ?? 900_000),
  })
  fs.writeFileSync(path.join(out, entry.log), `${r.stdout ?? ''}${r.stderr ?? ''}`)
  entry.exit = r.status ?? r.signal ?? String(r.error ?? 'unknown')
  entry.status = r.status === 0 ? 'done' : 'failed'
  if (powerNow() !== power) entry.status = 'power source changed'
  save()
  if (entry.status !== 'done') console.log(`  ${entry.status}: ${entry.log}`)
}
let i = 0
for (const c of cells) {
  console.log(`[${++i}/${cells.length}] ${c.id}`)
  run(c, runner, { THEME: c.theme, PAGE: c.page, TAB: c.tab, KIND: c.kind, INPUT: c.input, N: String(c.n), SIZE: c.size, PLAY: c.play ? '1' : '', TRACE: c.trace ? '1' : '0', OUT: path.join(out, c.result) })
}
for (const c of checks) {
  console.log(c.id)
  run(c, env.RUNNER ? [...runner, 'reversals'] : [process.execPath, 'e2e-panel-close-reversals.mjs'], { REPORT_ONLY: c.build === 'A' ? '1' : '' })
}
manifest.finished = new Date().toISOString()
save()
const { text, incomplete } = summarise(out)
fs.writeFileSync(path.join(out, 'summary.md'), `${text}\n`)
console.log(`\nSummary: ${path.join(out, 'summary.md')}${incomplete.length ? `  (${incomplete.length} incomplete)` : ''}`)
process.exit(incomplete.length ? 1 : 0)
