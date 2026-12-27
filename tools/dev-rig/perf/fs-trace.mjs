// The fullscreen player opening and closing, one Chromium trace per press
// (0.7.5): when the first picture of the motion is on screen, what became of
// every frame of it, and what the page did meanwhile. Same analysis and same
// limits as panel-trace.mjs (under Xvfb presentation times are simulated).
// Usage (from tools/dev-rig, built app):
//   THEME=glass|liquid-glass N=8 PLAY=1 SIZE=1920x1080 OUT=<json>
//   COVER=0   the bar's cover is taken away first, so only the sheet moves
//   perf/xrun.sh node perf/fs-trace.mjs
import fs from 'node:fs'
import { api, launch, RIG, sleep } from './lib.mjs'
import { frameWindow, intervalStats, mainWork, processWork, readMarks, windowFrames } from './panel-trace-analysis.mjs'
import { FULLSCREEN } from '../lib/open-fullscreen.mjs'

const env = process.env
const THEME = env.THEME || 'liquid-glass'
const N = Number(env.N || 8)
const CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink.user_timing', 'blink', 'cc', 'viz', 'gpu', 'benchmark', 'graphics.pipeline'].join(',')
const s = await launch({ userData: `${RIG}/userdata-fs-trace-${THEME}`, size: (env.SIZE || '1920x1080').split('x').map(Number), fresh: true })
const { win, cdp } = s
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate(({ list, theme, play, cover, full }) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(play)
  window.__cp.theme.getState().setTheme(theme)
  window.location.hash = '/library/albums'
  if (!cover) {
    const st = document.createElement('style')
    st.textContent = '.cp-player-cover { visibility: hidden !important; width: 0 !important; min-width: 0 !important }'
    document.head.appendChild(st)
  }
  // Marks: the press, the motion's start and its end, wherever they come from.
  window.__fs = {
    arm(token) {
      const seen = {}
      const mark = (k) => {
        if (seen[k]) return
        seen[k] = 1
        performance.mark(`rl:${token}:${k}`)
      }
      this.on = true
      const sheet = () => document.querySelector('[role="dialog"].cp-fullscreen-drawer')
      const tick = () => {
        if (!this.on) return
        const el = sheet()
        const moving = el?.getAnimations().some((a) => a.playState === 'running') ?? false
        if (seen.input) {
          if (moving) mark('slideRun')
          else if (seen.slideRun) mark('slideEnd')
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      this.press = () => {
        mark('input')
        if (sheet()) document.querySelector('[role=dialog] .electron-drag button').click()
        else document.querySelector(full).click()
      }
    },
  }
}, { list: songs, theme: THEME, play: env.PLAY === '1', cover: env.COVER !== '0', full: FULLSCREEN })
await sleep(4500)
const rows = []
for (let i = 0; i < 2 * (N + 1); i++) {
  const events = []
  const on = (e) => events.push(...e.value)
  cdp.on('Tracing.dataCollected', on)
  await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
  const token = `f${i}`
  await win.evaluate((t) => window.__fs.arm(t), token)
  await sleep(300)
  await win.evaluate(() => window.__fs.press())
  await sleep(1400)
  await win.evaluate(() => (window.__fs.on = false))
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', on)
  const { marks, pid } = readMarks(events, token)
  const { frames } = windowFrames(events, pid)
  const { input, slideRun, slideEnd } = marks
  const first = frames?.find((f) => f.begin >= slideRun - 1000 && f.animating && (f.fate === 'complete' || f.fate === 'partial'))
  rows.push({
    use: i < 2 ? 'first' : 'repeat',
    action: i % 2 ? 'close' : 'open',
    start: slideRun ? (slideRun - input) / 1000 : null,
    ms: slideEnd ? (slideEnd - slideRun) / 1000 : null,
    firstMotion: first ? (first.end - input) / 1000 : null,
    frames: slideEnd ? frameWindow(frames, slideRun, slideEnd) : null,
    work: slideEnd ? mainWork(events, slideRun, slideEnd) : null,
    before: slideRun ? mainWork(events, input, slideRun) : null,
    processes: slideEnd ? processWork(events, slideRun, slideEnd) : null,
  })
  await sleep(500)
}
const log = await win.evaluate(() => window.__cp.coverFlight?.map((x) => x.result + (x.reason ? `:${x.reason}` : '')) ?? null)
if (env.OUT) fs.writeFileSync(env.OUT, JSON.stringify({ theme: THEME, cover: env.COVER !== '0', play: env.PLAY === '1', rows, log }))
const r1 = (x) => (x === null || x === undefined ? '–' : Math.round(x * 10) / 10)
for (const use of ['first', 'repeat'])
  for (const action of ['open', 'close']) {
    const list = rows.filter((r) => r.use === use && r.action === action)
    const iv = intervalStats(list.flatMap((r) => r.frames?.intervals ?? []))
    const med = (f) => intervalStats(list.map(f).filter(Number.isFinite)).p50
    const sum = (k) => list.reduce((a, r) => a + (r.frames?.[k] ?? 0), 0)
    console.log(`${THEME} ${use} ${action} n=${list.length} start ${r1(med((r) => r.start))} first picture ${r1(med((r) => r.firstMotion))} moving ${r1(med((r) => r.ms))} intervals P50/P95/max ${iv.p50}/${iv.p95}/${iv.max} complete/partial/dropped ${sum('complete')}/${sum('partial')}/${sum('dropped')} script ${r1(med((r) => r.work?.script))} layout ${r1(med((r) => r.work?.layout))} paint ${r1(med((r) => r.work?.paint))} raster ${r1(med((r) => r.processes?.raster))}`)
  }
if (log) console.log(`covers: ${Object.entries(log.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {})).map(([k, n]) => `${k} × ${n}`).join(', ')}`)
await s.close()
