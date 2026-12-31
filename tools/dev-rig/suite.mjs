// Runs the end-to-end scripts one after the other and says plainly which
// passed (0.8.0). GitHub runs the same command in parts (--shard).
//
// Usage (from anywhere, app built with pnpm electron:build):
//   node tools/dev-rig/suite.mjs --rig small|big|none [--only <regex>]
//     [--shard 1/3] [--out <dir>] [--retry 1] [--list]
//     [--dir <another checkout>/tools/dev-rig]   to run an older version's own
//                                                scripts against its own build
// RIG=<folder> as for the scripts themselves. The rig's server must hold the
// library the scripts expect: small = setup.sh alone, big = make_big_library.
//
// A script fails when it exits with an error, prints a line that starts with
// FAIL, prints no PASS line at all, or takes too long. A script that passes
// only on the second try is listed as "unsteady", never hidden.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : process.argv[i + 1]
}
const DIR = path.resolve(arg('dir', here))
const WANT = arg('rig', 'small')
const ONLY = arg('only') ? new RegExp(arg('only')) : null
const RETRY = Number(arg('retry', 1))
const [SHARD, SHARDS] = arg('shard', '1/1').split('/').map(Number)
const OUT = path.resolve(arg('out', path.join(process.env.RIG || '/tmp/rimelight-rig', 'suite', WANT)))

// rig: which library; min: how long it may take; size: the screen.
// `min` is also what the shards are balanced by.
/** @type {{ f: string, rig: string, min?: number, size?: string, env?: Record<string, string> }[]} */
export const SCRIPTS = [
  // ---- the small library: playing, queue, sources of music
  { f: 'e2e.mjs', rig: 'small', min: 10, size: '1600x1000' },
  { f: 'e2e-features.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-library.mjs', rig: 'small', min: 10, size: '1440x900' },
  { f: 'library-server.mjs', rig: 'small', min: 4, env: { OWN: '1' } },
  { f: 'e2e-playlist-order.mjs', rig: 'small', min: 10, size: '1440x900' },
  { f: 'e2e-playlist-order.mjs', rig: 'small', min: 10, size: '1440x900', env: { THEME: 'liquid-glass', ONLY: 'move|drag|long' } },
  { f: 'e2e-song-menu.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-song-menu.mjs', rig: 'small', min: 8, size: '1440x900', env: { THEME: 'liquid-glass' } },
  { f: 'e2e-sign-in.mjs', rig: 'small', min: 5, size: '1440x900' },
  { f: 'e2e-safe-storage.mjs', rig: 'small', min: 5, size: '1440x900' },
  { f: 'e2e-quit.mjs', rig: 'small', min: 5 },
  { f: 'e2e-lost-page.mjs', rig: 'small', min: 4 },
  { f: 'e2e-damaged-files.mjs', rig: 'small', min: 4 },
  { f: 'e2e-escape.mjs', rig: 'small', min: 4 },
  { f: 'e2e-queue-engine.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-no-answer.mjs', rig: 'small', min: 6, size: '1440x900' },
  { f: 'e2e-play-again.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-broken-stream.mjs', rig: 'small', min: 20, size: '1440x900' },
  { f: 'e2e-mpv.mjs', rig: 'small', min: 12, size: '1600x1000' },
  { f: 'e2e-engine.mjs', rig: 'small', min: 4 },
  { f: 'e2e-sound.mjs', rig: 'small', min: 3 },
  { f: 'e2e-gapless.mjs', rig: 'small', min: 15 },
  { f: 'e2e-handoff.mjs', rig: 'small', min: 12, size: '1600x1000' },
  { f: 'e2e-playback-report.mjs', rig: 'small', min: 8, size: '1600x1000' },
  { f: 'e2e-local.mjs', rig: 'small', min: 6, size: '1600x1000' },
  { f: 'e2e-local-lyrics.mjs', rig: 'small', min: 5, size: '1600x1000' },
  { f: 'e2e-local-alac.mjs', rig: 'small', min: 8 },
  { f: 'e2e-m4a.mjs', rig: 'small', min: 5 },
  { f: 'e2e-lyrics-refresh.mjs', rig: 'small', min: 5 },
  { f: 'e2e-lyrics-words.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-lyrics-words.mjs', rig: 'small', min: 8, size: '1440x900', env: { THEME: 'liquid-glass', ONLY: 'panel$' } },
  { f: 'e2e-lyrics-words.mjs', rig: 'small', min: 8, size: '1440x900', env: { ENGINE: 'mpv', ONLY: 'panel$' } },
  { f: 'e2e-lyrics-light.mjs', rig: 'small', min: 10, size: '1440x900' },
  { f: 'e2e-lyrics-light.mjs', rig: 'small', min: 8, size: '1440x900', env: { THEME: 'liquid-glass', ONLY: 'light|start' } },
  { f: 'e2e-lyrics-light.mjs', rig: 'small', min: 8, size: '1440x900', env: { ENGINE: 'mpv', ONLY: 'panel|start|jumps' } },
  { f: 'e2e-queue-follow.mjs', rig: 'small', min: 5, size: '1440x900' },
  { f: 'e2e-backdrop-rest.mjs', rig: 'small', min: 3, size: '1440x900' },
  { f: 'e2e-lyrics-still.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-lyrics-still.mjs', rig: 'small', min: 6, size: '1440x900', env: { THEME: 'liquid-glass', SCALES: '1.25' } },
  { f: 'perf/lyrics-motion.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-live-covers.mjs', rig: 'small', min: 6, size: '1440x900' },
  { f: 'e2e-settings-backup.mjs', rig: 'small', min: 6, size: '1440x900' },
  { f: 'e2e-settings-open.mjs', rig: 'small', min: 3, size: '1440x900' },
  { f: 'e2e-address-fields.mjs', rig: 'small', min: 3, size: '1440x900' },
  { f: 'e2e-about.mjs', rig: 'small', min: 5, size: '1440x900' },
  { f: 'e2e-radio-button.mjs', rig: 'small', min: 4 },
  { f: 'e2e-frost.mjs', rig: 'small', min: 10 },
  { f: 'e2e-mini.mjs', rig: 'small', min: 8, size: '1440x900' },
  { f: 'e2e-mini.mjs', rig: 'small', min: 8, size: '1440x900', env: { ENGINE: 'mpv' } },
  { f: 'mini-layout.mjs', rig: 'small', min: 8 },
  // ---- the big library: long lists, motion, panels
  { f: 'e2e-scroll-layers.mjs', rig: 'big', min: 9 },
  { f: 'e2e-lists.mjs', rig: 'big', min: 9 },
  { f: 'e2e-work.mjs', rig: 'big', min: 5, size: '1440x900' },
  { f: 'e2e-bar-and-cards.mjs', rig: 'big', min: 3, size: '1440x900' },
  { f: 'e2e-behind-fullscreen.mjs', rig: 'big', min: 4, size: '1440x900' },
  { f: 'e2e-random-walk.mjs', rig: 'big', min: 8, size: '1440x900', env: { SEED: '3', STEPS: '260' } },
  { f: 'e2e-panel-glide.mjs', rig: 'big', min: 9, size: '1720x1000' },
  { f: 'e2e-panel-idle.mjs', rig: 'big', min: 6, size: '1720x1000' },
  { f: 'e2e-covers.mjs', rig: 'big', min: 3, size: '1440x900' },
  // Waits until the server has named the covers of 5 000 albums.
  { f: 'library-server.mjs', rig: 'big', min: 10, env: { SPREAD: '1' } },
  { f: 'e2e-071.mjs', rig: 'big', min: 6 },
  { f: 'e2e-account-scope.mjs', rig: 'big', min: 4 },
  { f: 'e2e-bright-cover.mjs', rig: 'big', min: 4 },
  { f: 'e2e-no-outside.mjs', rig: 'small' },
  { f: 'e2e-mini-open.mjs', rig: 'small', min: 3 },
  { f: 'e2e-names.mjs', rig: 'big', min: 6 },
  { f: 'e2e-album-panel.mjs', rig: 'big', min: 4 },
  { f: 'e2e-backdrop-race.mjs', rig: 'big', min: 4 },
  { f: 'e2e-command-filter.mjs', rig: 'big', min: 3 },
  { f: 'e2e-confirm-close.mjs', rig: 'big', min: 3 },
  { f: 'e2e-cover-flight.mjs', rig: 'big', min: 8 },
  { f: 'e2e-cover-late.mjs', rig: 'big', min: 4 },
  { f: 'e2e-escape-layers.mjs', rig: 'big', min: 4 },
  { f: 'e2e-grid-anchor.mjs', rig: 'big', min: 6 },
  { f: 'e2e-grid-sync.mjs', rig: 'big', min: 4 },
  { f: 'e2e-home-carousels.mjs', rig: 'big', min: 4 },
  { f: 'e2e-home-turn.mjs', rig: 'big', min: 9, size: '1440x900' },
  { f: 'e2e-library-tabs.mjs', rig: 'big', min: 4 },
  { f: 'e2e-loading.mjs', rig: 'big', min: 6 },
  { f: 'e2e-lyrics-browse.mjs', rig: 'big', min: 6 },
  { f: 'e2e-motion.mjs', rig: 'big', min: 4 },
  { f: 'e2e-motion-interrupt.mjs', rig: 'big', min: 4 },
  { f: 'e2e-native-state.mjs', rig: 'big', min: 3 },
  { f: 'e2e-panel-close-reversals.mjs', rig: 'big', min: 5 },
  { f: 'e2e-panel-focus.mjs', rig: 'big', min: 8 },
  { f: 'e2e-panel-interrupt.mjs', rig: 'big', min: 4 },
  { f: 'e2e-panel-reversals.mjs', rig: 'big', min: 4 },
  { f: 'e2e-perf-display.mjs', rig: 'big', min: 3 },
  { f: 'e2e-perf-info.mjs', rig: 'big', min: 4 },
  { f: 'e2e-player-snapshot.mjs', rig: 'big', min: 3 },
  { f: 'e2e-progress-lyrics.mjs', rig: 'big', min: 12 },
  { f: 'e2e-queue-autoscroll.mjs', rig: 'big', min: 4 },
  { f: 'e2e-queue-cancel.mjs', rig: 'big', min: 4 },
  { f: 'e2e-queue-drag.mjs', rig: 'big', min: 4 },
  { f: 'e2e-queue-undo.mjs', rig: 'big', min: 5 },
  { f: 'e2e-seek.mjs', rig: 'big', min: 4 },
  { f: 'e2e-sticky-title.mjs', rig: 'big', min: 3 },
  { f: 'e2e-theme-switch.mjs', rig: 'big', min: 4 },
  { f: 'e2e-window-restore.mjs', rig: 'big', min: 6 },
]

/** The scripts of this shard: the long ones are dealt out first. */
function pick() {
  const all = SCRIPTS.filter(
    (s) => s.rig === WANT && (!ONLY || ONLY.test(s.f)) && fs.existsSync(path.join(DIR, s.f)),
  )
  const parts = Array.from({ length: SHARDS }, () => ({ min: 0, list: [] }))
  for (const s of [...all].sort((a, b) => (b.min ?? 5) - (a.min ?? 5))) {
    const p = parts.reduce((x, y) => (y.min < x.min ? y : x))
    p.min += s.min ?? 5
    p.list.push(s)
  }
  const mine = new Set(parts[SHARD - 1].list)
  return all.filter((s) => mine.has(s))
}

function run(s, attempt) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const log = path.join(OUT, `${s.f.replace('.mjs', '').replace('/', '-')}${attempt ? `.${attempt + 1}` : ''}.log`)
    const file = fs.createWriteStream(log)
    const child = spawn('bash', ['perf/xrun.sh', 'node', s.f], {
      cwd: DIR,
      env: { ...process.env, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', SIZE: s.size ?? '1920x1080', ...s.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let text = ''
    const take = (d) => {
      text += d
      file.write(d)
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    let late = false
    const timer = setTimeout(
      () => {
        late = true
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {}
      },
      (s.min ?? 5) * 60_000,
    )
    child.on('close', (code) => {
      clearTimeout(timer)
      file.end()
      const lines = text.split('\n')
      const passed = lines.filter((l) => /^\s*(PASS|✓|ok\b)/.test(l)).length
      const failed = lines.filter((l) => /^\s*(FAIL|✗|not ok\b)/.test(l))
      const good = !late && code === 0 && !failed.length && passed > 0
      resolve({
        script: s.f,
        good,
        passed,
        // Without a single FAIL it broke off: its last words say why.
        failed: (failed.length || good ? failed : lines.filter((l) => /Error/.test(l) && !/agent-proxy/.test(l)).slice(-3)).map((l) => l.trim().slice(0, 240)),
        why: late ? `longer than ${s.min ?? 5} minutes` : code ? `exit ${code}` : passed ? '' : 'no PASS line',
        seconds: Math.round((Date.now() - t0) / 1000),
      })
    })
  })
}

if (import.meta.url !== `file://${process.argv[1]}`) {
  // Only the list is wanted (break-check.mjs).
} else await main()

async function main() {
const list = pick()
if (process.argv.includes('--list')) {
  for (const s of list) console.log(`${String(s.min ?? 5).padStart(3)} min  ${s.f}`)
  process.exit(0)
}
fs.mkdirSync(OUT, { recursive: true })
const results = []
for (const s of list) {
  let r = await run(s, 0)
  const first = r
  for (let i = 1; !r.good && i <= RETRY; i++) r = await run(s, i)
  if (r.good && !first.good) r = { ...r, unsteady: true, firstTry: { failed: first.failed, why: first.why } }
  results.push(r)
  console.log(
    `${r.good ? (r.unsteady ? 'UNSTEADY' : 'PASS') : 'FAIL'} ${r.script} (${r.passed} checks, ${r.seconds} s)${r.why ? ` – ${r.why}` : ''}`,
  )
  for (const f of (r.good ? first.failed : r.failed).slice(0, 12)) console.log(`     ${f}`)
  fs.writeFileSync(path.join(OUT, `results-${SHARD}.json`), JSON.stringify(results, null, 1))
}
const bad = results.filter((r) => !r.good)
const shaky = results.filter((r) => r.unsteady)
console.log(
  `\n${results.length - bad.length} of ${results.length} scripts passed, ${results.reduce((n, r) => n + r.passed, 0)} checks${shaky.length ? `; only on the second try: ${shaky.map((r) => r.script).join(', ')}` : ''}`,
)
if (process.env.GITHUB_STEP_SUMMARY) {
  const row = (r) =>
    `| ${r.script} | ${r.good ? (r.unsteady ? 'second try' : 'passed') : '**failed**'} | ${r.passed} | ${r.seconds} s | ${(r.good ? '' : r.failed[0] || r.why).replaceAll('|', '/')} |`
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### End-to-end, ${WANT} library, part ${SHARD} of ${SHARDS}\n\n| Script | Result | Checks | Time | First problem |\n|---|---|---|---|---|\n${results.map(row).join('\n')}\n`,
  )
}
process.exit(bad.length ? 1 : 0)
}
