// Background cost (0.7.1, follow-up §10): CPU per process while Rimelight
// plays or is paused, visible, minimized and hidden in the tray, and the
// work of coming back after a long stretch in the background.
// For each state: CPU % per process type (Electron's app.getAppMetrics over
// the measuring window), the page's animation frames and timers, and whether
// the page saw itself as hidden. Restore: the longest frame and main-thread
// work in the first second after showing the window again, and that the
// progress bar and lyrics are right at once.
// Usage (from tools/dev-rig): THEME=glass|liquid-glass ENGINE=html|mpv
//   SECONDS=15 BACKGROUND=60 perf/xrun.sh node perf/background.mjs [out.json]
import fs from 'node:fs'
import { api, findAlbum, launch, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'glass'
const ENGINE = process.env.ENGINE || 'html'
const SEC = Number(process.env.SECONDS || 15)
const BACKGROUND = Number(process.env.BACKGROUND || 60)

const s = await launch({
  userData: `${RIG}/userdata-background-${THEME}`,
  size: [1440, 900],
  engine: ENGINE,
})
const { win, app } = s
await win.context().addInitScript(() => {
  window.__bg = { raf: 0, timers: 0, hidden: 0 }
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      window.__bg.raf++
      cb(t)
    })
  const st = window.setTimeout.bind(window)
  window.setTimeout = (cb, ms, ...a) =>
    st(
      typeof cb === 'function'
        ? (...x) => {
            window.__bg.timers++
            cb(...x)
          }
        : cb,
      ms,
      ...a,
    )
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') window.__bg.hidden++
  })
})
await win.reload()
await sleep(3500)
await win
  .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  .catch(() => {})
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
const perf = (
  await api('search3', {
    query: 'Perf Song',
    songCount: 10,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song
  .filter((x) => x.artist === 'Perf Rig')
  .sort((a, b) => a.title.localeCompare(b.title))
const threeHours = (
  await api('getAlbum', { id: (await findAlbum('Three Hours')).id })
).album.song
await win.evaluate((l) => {
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 0)
  a.setPlayingState(true)
}, threeHours)
await win.evaluate(() => (window.location.hash = '/'))
await sleep(4000)

const bw = (fn) =>
  app.evaluate(({ BrowserWindow, webContents }, f) => {
    const w = webContents
      .getAllWebContents()
      .map((c) => BrowserWindow.fromWebContents(c))
      .find(Boolean)
    // biome-ignore lint/security/noGlobalEval: test harness, a fixed string
    return eval(f)(w)
  }, fn)

async function measure(label) {
  await app.evaluate(({ app: a }) => a.getAppMetrics()) // starts the CPU window
  const before = await win.evaluate(() => ({ ...window.__bg }))
  await sleep(SEC * 1000)
  const metrics = await app.evaluate(({ app: a }) => a.getAppMetrics())
  const after = await win.evaluate(() => ({
    ...window.__bg,
    vis: document.visibilityState,
  }))
  const cpu = {}
  for (const m of metrics)
    cpu[m.type] =
      Math.round(((cpu[m.type] ?? 0) + m.cpu.percentCPUUsage) * 10) / 10
  const row = {
    state: label,
    cpu,
    totalCpu:
      Math.round(Object.values(cpu).reduce((a, b) => a + b, 0) * 10) / 10,
    rafPerSec: Math.round(((after.raf - before.raf) / SEC) * 10) / 10,
    timersPerSec: Math.round(((after.timers - before.timers) / SEC) * 10) / 10,
    page: after.vis,
  }
  console.log(
    `${label.padEnd(28)} CPU ${String(row.totalCpu).padStart(5)} % (${Object.entries(
      cpu,
    )
      .map(([k, v]) => `${k} ${v}`)
      .join(
        ', ',
      )}) | rAF ${row.rafPerSec}/s | timers ${row.timersPerSec}/s | page ${row.page}`,
  )
  return row
}

const STATES = Number(process.env.STATES || 99)
const rows = []
const playing = (on) =>
  win.evaluate(
    (p) => window.__cp.player.getState().actions.setPlayingState(p),
    on,
  )
rows.push(await measure('1 visible, playing'))
await playing(false)
rows.push(await measure('2 visible, paused'))
if (STATES <= 2) {
  await s.close()
  process.exit(0)
}
await playing(true)
await bw('(w) => w.minimize()')
await sleep(1500)
rows.push(await measure('3 minimized, playing'))
await playing(false)
rows.push(await measure('4 minimized, paused'))
await bw('(w) => w.restore()')
await sleep(1500)
await playing(true)
await bw('(w) => w.hide()')
await sleep(1500)
rows.push(await measure('5 tray, playing'))
await playing(false)
rows.push(await measure('6 tray, paused'))
await bw('(w) => w.show()')
await sleep(1500)
// The fullscreen player (moving background) minimized.
await win.evaluate(() =>
  window.__cp.player.getState().fullscreen.setIsFullscreen(true),
)
await playing(true)
await sleep(2500)
rows.push(await measure('fullscreen, visible, playing'))
await bw('(w) => w.minimize()')
await sleep(1500)
rows.push(await measure('fullscreen, minimized, playing'))
await bw('(w) => w.restore()')
await sleep(1500)
await win.evaluate(() =>
  window.__cp.player.getState().fullscreen.setIsFullscreen(false),
)
await sleep(1500)

// 7. A long stretch in the background with lyrics open, then back.
await win.evaluate((l) => {
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 0)
  a.setPlayingState(true)
}, perf)
await sleep(1500)
await win.locator('[data-testid="player-lyrics-button"]').click()
await sleep(2500)
await bw('(w) => w.minimize()')
await sleep(BACKGROUND * 1000)
// Starts measuring with the first frames after the window comes back (the
// page may not report itself hidden while minimized: frames tell).
await bw('(w) => w.restore()')
const back = await win.evaluate(
  () =>
    new Promise((res) => {
      const iv = []
      let last = 0
      let t0 = 0
      const tick = (t) => {
        if (!t0) t0 = t
        if (last) iv.push(t - last)
        last = t
        if (t - t0 < 1000) requestAnimationFrame(tick)
        else {
          const el = window.__cp.player.getState().playerState.audioPlayerRef
          const fill = document.querySelector(
            '[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]',
          )
          const m = fill
            ? new DOMMatrix(getComputedStyle(fill).transform)
            : null
          const dur = window.__cp.player.getState().playerState.currentDuration
          // Synced lyric lines: the current one is drawn at full size.
          const ps = [...document.querySelectorAll('p')].filter((p) =>
            p.style.transform.startsWith('scale('),
          )
          const active = ps.findIndex((p) => p.style.transform === 'scale(1)')
          res({
            longest: Math.round(Math.max(...iv)),
            frames: iv.length,
            barSeconds: m
              ? Math.round((1 + m.m41 / fill.offsetWidth) * dur * 100) / 100
              : null,
            elementSeconds: Math.round(el.currentTime * 100) / 100,
            activeLine: active,
            expectedLine: Math.max(-1, Math.floor((el.currentTime - 1) / 2.5)),
          })
        }
      }
      requestAnimationFrame(tick)
    }),
)

rows.push({ state: `7 restored after ${BACKGROUND} s`, ...back })
console.log(
  `7 restored after ${BACKGROUND} s     longest frame in the first second ${back.longest} ms (${back.frames} frames); bar ${back.barSeconds} s vs element ${back.elementSeconds} s; lyrics line ${back.activeLine} (expected ${back.expectedLine})`,
)
const out = process.argv[2]
if (out)
  fs.writeFileSync(
    out,
    `${JSON.stringify({ theme: THEME, engine: ENGINE, seconds: SEC, rows }, null, 1)}\n`,
  )
await s.close()
process.exit(0)
