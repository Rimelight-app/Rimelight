// What stays behind after many panel toggles (0.7.5: in stages). Opens and
// closes the right-hand panel and compares, at rest after leaving the page
// and coming back, with garbage collected: JS heap, DOM nodes, nodes no
// longer in the page but still held ("detached", from a heap snapshot),
// event listeners, lens filters, running animations and the memory of each
// process. A leak keeps growing from stage to stage; warm-up doesn't.
// Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass TAB=queue|lyrics|both STAGES=10,100,500
//   OUT=<file.json> perf/xrun.sh node perf/panel-soak.mjs
//   TOGGLES=100 is short for STAGES=100. SLIDES=1 waits out every slide;
//   otherwise every third one is turned round on the way.
import fs from 'node:fs'
import { api, launch, processMetrics, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const TAB = process.env.TAB || 'both'
const STAGES = (process.env.STAGES || process.env.TOGGLES || '10,100,500').split(',').map(Number)
const s = await launch({ userData: `${RIG}/userdata-panel-soak-${THEME}-${TAB}`, size: [1280, 800], fresh: true })
const { app, win, cdp } = s
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
const go = async (h, ms) => {
  await win.evaluate((x) => (window.location.hash = x), h)
  await sleep(ms)
}
await go('/library/albums', 4000)
await cdp.send('Performance.enable')
/** Detached DOM nodes: the heap snapshot marks them itself. */
async function detached() {
  const chunks = []
  const on = (e) => chunks.push(e.chunk)
  cdp.on('HeapProfiler.addHeapSnapshotChunk', on)
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  cdp.off('HeapProfiler.addHeapSnapshotChunk', on)
  const { snapshot, nodes, strings } = JSON.parse(chunks.join(''))
  const f = snapshot.meta.node_fields
  const width = f.length
  const at = f.indexOf('detachedness')
  if (at < 0) return null
  const name = f.indexOf('name')
  const by = {}
  let n = 0
  for (let i = 0; i < nodes.length; i += width)
    if (nodes[i + at] === 2) {
      n++
      const k = strings[nodes[i + name]].slice(0, 40)
      by[k] = (by[k] ?? 0) + 1
    }
  return { n, most: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5) }
}
const snapshot = async (toggles) => {
  // At rest, on a page mounted anew: what the page itself holds is the same.
  await go('/library/genres', 1200)
  await go('/library/albums', 2500)
  for (let i = 0; i < 3; i++) {
    await cdp.send('HeapProfiler.collectGarbage')
    await sleep(250)
  }
  const { metrics } = await cdp.send('Performance.getMetrics')
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]))
  const dom = await win.evaluate(() => ({
    lensFilters: document.querySelectorAll('svg filter[id^="lg-lens"]').length,
    lenses: document.querySelectorAll('[data-lens]').length,
    animations: document.getAnimations().length,
  }))
  const row = {
    toggles,
    heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1),
    nodes: m.Nodes,
    listeners: m.JSEventListeners,
    ...dom,
    detached: await detached(),
    processes: await processMetrics(app),
  }
  console.log(JSON.stringify(row))
  return row
}
const click = (id) => win.evaluate((b) => document.querySelector(`[data-testid=${b}]`).click(), id)
/** Until the panel is where it was asked to go; how long that took. */
const settled = (open) =>
  win.evaluate(async (open) => {
    const p = document.querySelector('[data-testid=side-panel-queue]').closest('aside')
    const t0 = performance.now()
    while (performance.now() - t0 < 4000) {
      await new Promise((r) => requestAnimationFrame(r))
      if (p.hasAttribute('data-shown') === open && !p.getAnimations().some((a) => a instanceof CSSTransition)) return performance.now() - t0
    }
    return -1
  }, open)
const times = []
let late = 0
const rows = []
// Warm: both tabs seen once, images and styles loaded.
for (const id of ['player-queue-button', 'player-lyrics-button']) {
  await click(id)
  await settled(true)
  await sleep(300)
  await click(id)
  await settled(false)
}
rows.push(await snapshot(0))
let done = 0
for (const stage of STAGES) {
  for (; done < stage; done++) {
    const tab = TAB === 'both' ? (done % 2 ? 'lyrics' : 'queue') : TAB
    const id = `player-${tab}-button`
    await click(id)
    if (!process.env.SLIDES && done % 3 === 2) {
      await sleep(90)
      await click(id)
      await sleep(40)
      await click(id)
    }
    const t = await settled(true)
    if (t < 0) late++
    times.push(t)
    await click(id)
    if ((await settled(false)) < 0) late++
    await sleep(30)
  }
  rows.push(await snapshot(done))
}
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const doc = {
  theme: THEME,
  tab: TAB,
  rows,
  firstTenSettleMs: +med(times.slice(0, 10)).toFixed(1),
  lastTenSettleMs: +med(times.slice(-10)).toFixed(1),
  neverSettled: late,
  errors: s.errors,
}
console.log(JSON.stringify({ ...doc, rows: undefined }))
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(doc, null, 1))
await s.close()
process.exit(late || s.errors.length ? 1 : 0)
