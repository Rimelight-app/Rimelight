// What a song change costs (0.7.5): the background's fade between two covers,
// traced for 2 s from the skip, with the window's page (WHERE=page) or the
// fullscreen player (WHERE=full) in front. Counts Chromium's frame verdicts
// and the CPU time of the drawing process and of raster.
// Usage (from tools/dev-rig): THEME=glass|liquid-glass WHERE=page|full N=8
//   OUT=<json> perf/xrun.sh node perf/song-change.mjs
import fs from 'node:fs'
import { api, launch, RIG, sleep } from './lib.mjs'
import { frameWindow, intervalStats, processWork, readMarks, windowFrames } from './panel-trace-analysis.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const FULL = process.env.WHERE === 'full'
const N = Number(process.env.N || 8)
const CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'cc', 'viz', 'gpu', 'benchmark', 'graphics.pipeline'].join(',')
const s = await launch({ userData: `${RIG}/userdata-song-change-${THEME}`, size: (process.env.SIZE || '1920x1080').split('x').map(Number), fresh: true })
const { win, cdp } = s
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate(({ list, theme }) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList([...list, ...list, ...list, ...list], 0)
  a.setPlayingState(false)
  window.__cp.theme.getState().setTheme(theme)
  window.location.hash = '/library/albums'
}, { list: songs, theme: THEME })
await sleep(4000)
if (FULL) {
  await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
  await sleep(1500)
}
const rows = []
for (let i = 0; i < N; i++) {
  const events = []
  const on = (e) => events.push(...e.value)
  cdp.on('Tracing.dataCollected', on)
  await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
  await sleep(200)
  await win.evaluate((t) => {
    performance.mark(`rl:${t}:input`)
    window.__cp.player.getState().actions.playNextSong()
  }, `s${i}`)
  await sleep(2100)
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', on)
  const { marks, pid } = readMarks(events, `s${i}`)
  const { frames } = windowFrames(events, pid)
  const end = marks.input + 2_000_000
  rows.push({ frames: frameWindow(frames, marks.input, end), processes: processWork(events, marks.input, end) })
  await sleep(300)
}
const med = (f) => intervalStats(rows.map(f)).p50
const sum = (k) => rows.reduce((a, r) => a + (r.frames?.[k] ?? 0), 0)
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ theme: THEME, full: FULL, rows }))
console.log(`${THEME} ${FULL ? 'fullscreen' : 'page'} n=${N} raster ${med((r) => r.processes?.raster)} ms, drawing ${med((r) => r.processes?.vizDraw)} ms in 2 s; complete/partial/dropped ${sum('complete')}/${sum('partial')}/${sum('dropped')}`)
await s.close()
