// 0.7.1 (follow-up §11): a long session, sampled every minute. 60-second
// songs with synced lyrics on repeat (a song change every minute), and each
// minute the things people do: the Queue and Lyrics panels, fullscreen, the
// Albums grid and a big playlist scrolled, a menu, tooltips, a resize.
// Samples, after a forced garbage collection: JS heap, DOM nodes (incl.
// detached ones still held), event listeners, documents, running
// animations, Liquid Glass lens cache (maps, bytes, blob URLs, Worker),
// memory of every process (main, renderer, GPU). Growth = last 10 minutes'
// average minus the first 10 minutes' (after a 3-minute warm-up).
// Usage (from tools/dev-rig):
//   MINUTES=40 THEME=liquid-glass RIMELIGHT_APP=/tmp/rl-x \
//     perf/xrun.sh node perf/soak.mjs [out.json]
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep } from './lib.mjs'

const MINUTES = Number(process.env.MINUTES || 40)
const THEME = process.env.THEME || 'liquid-glass'
// SKIP=playlist,panels,… leaves parts of the minute's use out (to find
// what makes memory grow); SKIP=all only plays.
const SKIP = new Set((process.env.SKIP || '').split(',').filter(Boolean))

const s = await launch({
  userData: path.join(RIG, `userdata-soak-${THEME}`),
  size: [1600, 900],
  fresh: true,
  args: ['--enable-precise-memory-info'],
})
const { win, app } = s
const errors = []
win.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
await sleep(2500)
const songs = (
  await api('search3', {
    query: 'Perf Song',
    songCount: 10,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const playlist = (await api('getPlaylists')).playlists.playlist.find(
  (p) => p.name === 'Big Playlist 10000',
)
await win.evaluate(
  ({ l, theme }) => {
    window.__cp.theme.getState().setTheme(theme)
    const a = window.__cp.player.getState().actions
    a.setSongList(l, 0)
    a.setPlayingState(true)
  },
  { l: songs, theme: THEME },
)
const loop = win.locator('[data-testid=player-button-loop]')
if ((await loop.getAttribute('data-state')) !== 'active') await loop.click()
const cdp = await win.context().newCDPSession(win)

const go = async (h, wait = 2000) => {
  await win.evaluate((x) => (window.location.hash = x), h)
  await sleep(wait)
}
const click = (id) =>
  win.locator(`[data-testid="${id}"]`).first().click({ timeout: 5000 })
const wheel = async (n, dy) => {
  await win.mouse.move(800, 400)
  for (let i = 0; i < n; i++) {
    await win.mouse.wheel(0, dy)
    await sleep(40)
  }
}
/** About 40 s of use. */
async function exercise(minute) {
  if (SKIP.has('all')) return
  await go('/library/albums')
  await wheel(30, 300)
  await wheel(30, -300)
  if (playlist && !SKIP.has('playlist')) {
    await go(`/library/playlists/${playlist.id}`, 3000)
    await wheel(30, 300)
  }
  for (const id of ['player-queue-button', 'player-lyrics-button']) {
    await click(id)
    await sleep(1500)
    await click(id)
    await sleep(600)
  }
  for (const id of [
    'player-button-prev',
    'player-like-button',
    'player-queue-button',
  ]) {
    const b = await win.locator(`[data-testid="${id}"]`).first().boundingBox()
    if (b) await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await sleep(900)
  }
  await go('/library/albums')
  await win
    .locator('[data-testid="card-title"]')
    .first()
    .click({ button: 'right' })
    .catch(() => {})
  await sleep(700)
  await win.keyboard.press('Escape')
  await win.evaluate(() =>
    window.__cp.player.getState().fullscreen.setIsFullscreen(true),
  )
  await sleep(4000)
  await win.evaluate(() =>
    window.__cp.player.getState().fullscreen.setIsFullscreen(false),
  )
  if (minute % 5 === 0)
    await app.evaluate(async ({ BrowserWindow, webContents }) => {
      const bw = webContents
        .getAllWebContents()
        .map((c) => BrowserWindow.fromWebContents(c))
        .find(Boolean)
      bw.setSize(1300, 800)
      await new Promise((r) => setTimeout(r, 800))
      bw.setSize(1600, 900)
    })
  await go('/', 1500)
}

async function sample(minute) {
  await cdp.send('HeapProfiler.collectGarbage')
  await sleep(500)
  const heap = await cdp.send('Runtime.getHeapUsage')
  const dom = await cdp.send('Memory.getDOMCounters')
  const page = await win.evaluate(() => ({
    liveNodes: document.getElementsByTagName('*').length,
    animations: document.getAnimations().length,
    images: document.images.length,
    lens: window.__cp.lensMapStats?.() ?? null,
    song: window.__cp.player.getState().songlist.currentSong?.title,
  }))
  const procs = await app.evaluate(({ app }) =>
    app.getAppMetrics().map((p) => ({
      type: p.type,
      mb: Math.round(p.memory.workingSetSize / 1024),
      cpu: Math.round(p.cpu.percentCPUUsage * 10) / 10,
    })),
  )
  const byType = {}
  for (const p of procs) byType[p.type] = (byType[p.type] || 0) + p.mb
  const row = {
    minute,
    heapMB: Math.round((heap.usedSize / 1048576) * 10) / 10,
    nodes: dom.nodes,
    liveNodes: page.liveNodes,
    listeners: dom.jsEventListeners,
    documents: dom.documents,
    animations: page.animations,
    images: page.images,
    lens: page.lens,
    processMB: byType,
    song: page.song,
  }
  console.log(JSON.stringify(row))
  return row
}

const rows = [await sample(0)]
for (let minute = 1; minute <= MINUTES; minute++) {
  const t0 = Date.now()
  await exercise(minute).catch((e) =>
    console.log(`use failed: ${e.message.split('\n')[0]}`),
  )
  await sleep(Math.max(0, 60_000 - (Date.now() - t0) - 1000))
  rows.push(await sample(minute))
}
// What of the renderer's memory is cache Chromium gives back when asked
// (memory pressure), and what stays.
await cdp.send('Memory.simulatePressureNotification', { level: 'critical' })
await sleep(5000)
const afterPressure = await sample(MINUTES + 0.5)
await s.close()

const avg = (xs, f) => xs.reduce((a, r) => a + f(r), 0) / xs.length
const first = rows.slice(3, 13)
const last = rows.slice(-10)
const growth = (f) => Math.round((avg(last, f) - avg(first, f)) * 10) / 10
const summary = {
  minutes: MINUTES,
  theme: THEME,
  growth: {
    heapMB: growth((r) => r.heapMB),
    nodes: growth((r) => r.nodes),
    listeners: growth((r) => r.listeners),
    rendererMB: growth((r) => r.processMB.Tab ?? 0),
    mainMB: growth((r) => r.processMB.Browser ?? 0),
    gpuMB: growth((r) => r.processMB.GPU ?? 0),
    lensBytes: growth((r) => r.lens?.bytes ?? 0),
  },
  rendererMBAfterPressure: afterPressure.processMB.Tab ?? null,
  maxLensEntries: Math.max(...rows.map((r) => r.lens?.entries ?? 0)),
  maxLensMB:
    Math.round(
      (Math.max(...rows.map((r) => r.lens?.bytes ?? 0)) / 1048576) * 10,
    ) / 10,
  errors,
}
console.log(JSON.stringify(summary, null, 1))
if (process.argv[2])
  fs.writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 1))
process.exit(0)
