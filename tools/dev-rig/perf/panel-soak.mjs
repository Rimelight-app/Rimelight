// 0.7.4 follow-up: resources after many panel toggles. Opens and closes the
// panel TOGGLES times (default 100, alternating Queue and Lyrics) on a page
// and compares, after a forced GC, JS heap, DOM nodes, event listeners,
// Liquid Glass lens filters and ResizeObservers-in-use proxies (lens count)
// before and after, plus the median open-to-settled time of the first and
// last ten toggles. Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass PAGE=albums TOGGLES=100 perf/xrun.sh node perf/panel-soak.mjs
import { api, launch, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const TOGGLES = Number(process.env.TOGGLES || 100)
const s = await launch({ userData: `${RIG}/userdata-panel-soak-${THEME}`, size: [1280, 800], fresh: true })
const { win, cdp } = s
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
await win.evaluate(() => (window.location.hash = '/library/albums'))
await sleep(4000)
await cdp.send('Performance.enable')
const snapshot = async () => {
  await cdp.send('HeapProfiler.collectGarbage')
  await sleep(300)
  const { metrics } = await cdp.send('Performance.getMetrics')
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]))
  const dom = await win.evaluate(() => ({
    lensFilters: document.querySelectorAll('svg filter[id^="lg-lens"]').length,
    lenses: document.querySelectorAll('[data-lens]').length,
  }))
  return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, ...dom }
}
const settleTime = (id) =>
  win.evaluate(async (bid) => {
    const t0 = performance.now()
    document.querySelector(`[data-testid=${bid}]`).click()
    const panel = document.querySelector('aside[aria-hidden]')
    for (;;) {
      await new Promise((r) => requestAnimationFrame(r))
      if (panel.hasAttribute('data-shown') && !panel.getAnimations().length) return performance.now() - t0
      if (performance.now() - t0 > 3000) return -1
    }
  }, id)
const before = await snapshot()
const times = []
for (let i = 0; i < TOGGLES; i++) {
  const id = i % 2 ? 'player-lyrics-button' : 'player-queue-button'
  times.push(await settleTime(id))
  await sleep(120)
  await win.evaluate((bid) => document.querySelector(`[data-testid=${bid}]`).click(), id)
  await sleep(450)
}
const after = await snapshot()
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const r = {
  theme: THEME,
  toggles: TOGGLES,
  before,
  after,
  firstTenSettleMs: +med(times.slice(0, 10)).toFixed(1),
  lastTenSettleMs: +med(times.slice(-10)).toFixed(1),
  errors: s.errors.length,
}
console.log(JSON.stringify(r))
await s.close()
