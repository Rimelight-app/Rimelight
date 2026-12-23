// 0.7.4 (SB-01): the right-hand panel from the click to the settled frame,
// phase by phase, opening and closing separately, per tab, first use and
// repeats. The older panel-open.mjs (kept as it was) pools Queue and Lyrics
// and only scores opening.
//
// For each action, times in ms from the pointerdown's event timestamp:
//   firstFrame   first animation frame after the input
//   shown        the panel's data-shown changed (slide direction decided)
//   slideRun     the panel's transform transition started (transitionrun)
//   slideEnd     it ended (transitionend) or was cancelled (slideCancel)
//   pageEnd      the page inset's padding transition ended
//   settled      Liquid Glass: the live lens handed over to the sample
//   gridWrites   style writes on the grid (--gw) during the action
// plus frame intervals from the input to the end + TAIL ms (default 300):
// max, P95, and how many exceeded 1.5× the median interval.
// Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass PAGE=albums|home|playlist|album N=5
//   RIMELIGHT_APP=<app> perf/xrun.sh node perf/panel-phases.mjs
// Under Xvfb this attributes order and CPU-side work; it is not evidence of
// presentation on a real display or GPU.
import { api, findAlbum, findPlaylist, launch, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const PAGE = process.env.PAGE || 'albums'
const N = Number(process.env.N || 5)
const TAIL = Number(process.env.TAIL || 300)
const s = await launch({
  userData: `${RIG}/userdata-panel-phases-${THEME}-${PAGE}`,
  size: [1600, 900],
  fresh: true,
})
const { win } = s
const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
const hash = {
  albums: '/library/albums',
  home: '/',
  playlist: `/library/playlists/${(await findPlaylist('Big Playlist 10000')).id}`,
  album: `/library/albums/${(await findAlbum('Big Album')).id}`,
}[PAGE]
await win.evaluate((h) => (window.location.hash = h), hash)
await sleep(4000)

// Recorder installed once; each action arms it.
await win.evaluate((tail) => {
  const panel = () => document.querySelector('aside[aria-hidden]')
  window.__phase = {
    arm() {
      const r = { t0: 0, marks: {}, intervals: [], gridWrites: 0, longTasks: 0 }
      const p = panel()
      const page =
        document.querySelector('.lg-page') ||
        document.querySelector('[data-slot=page-inset]') ||
        // Until 0.7.5.
        document.querySelector('main')
      const mark = (k, t = performance.now()) => {
        if (r.t0 && r.marks[k] === undefined) r.marks[k] = +(t - r.t0).toFixed(1)
      }
      const onDown = (e) => {
        if (!r.t0) r.t0 = e.timeStamp
        requestAnimationFrame((t) => mark('firstFrame', t))
      }
      window.addEventListener('pointerdown', onDown, { capture: true })
      const mo = new MutationObserver((list) => {
        for (const m of list) {
          if (m.target === p && m.attributeName === 'data-shown') mark('shown')
          if (m.target === p && m.attributeName === 'data-settled' && p.hasAttribute('data-settled')) mark('settled')
          if (m.attributeName === 'style' && m.target !== p && m.target.style?.getPropertyValue('--gw')) r.gridWrites++
        }
      })
      mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-shown', 'data-settled', 'style'] })
      const onRun = (e) => e.target === p && e.propertyName === 'transform' && mark('slideRun')
      const onEnd = (e) => {
        if (e.target === p && e.propertyName === 'transform') mark('slideEnd')
        if (e.target === page && e.propertyName.startsWith('padding')) mark('pageEnd')
      }
      const onCancel = (e) => e.target === p && e.propertyName === 'transform' && mark('slideCancel')
      document.addEventListener('transitionrun', onRun, true)
      document.addEventListener('transitionend', onEnd, true)
      document.addEventListener('transitioncancel', onCancel, true)
      let po
      try {
        po = new PerformanceObserver((l) => (r.longTasks += l.getEntries().length))
        po.observe({ type: 'longtask' })
      } catch {}
      let last = 0
      let stop = false
      const tick = (t) => {
        if (r.t0 && last) r.intervals.push(+(t - last).toFixed(2))
        last = t
        if (!stop) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      window.__phase.done = () =>
        new Promise((res) => {
          const end = () => r.marks.slideEnd ?? r.marks.slideCancel ?? 0
          const wait = () => {
            const since = r.t0 ? performance.now() - r.t0 : 0
            const ended = end() > 0
            const settling = document.querySelector('aside[aria-hidden]')?.hasAttribute('data-shown') &&
              document.documentElement.classList.contains('liquid-glass') && r.marks.settled === undefined
            if (r.t0 && ((ended && !settling && since > Math.max(end(), r.marks.pageEnd ?? 0) + tail) || since > 2500)) {
              stop = true
              mo.disconnect()
              po?.disconnect()
              window.removeEventListener('pointerdown', onDown, { capture: true })
              document.removeEventListener('transitionrun', onRun, true)
              document.removeEventListener('transitionend', onEnd, true)
              document.removeEventListener('transitioncancel', onCancel, true)
              const iv = [...r.intervals].sort((a, b) => a - b)
              const med = iv[Math.floor(iv.length / 2)] || 0
              res({
                ...r.marks,
                gridWrites: r.gridWrites,
                longTasks: r.longTasks,
                frames: iv.length,
                medianInterval: med,
                p95Interval: iv[Math.floor(iv.length * 0.95)] || 0,
                maxInterval: iv.at(-1) || 0,
                over1_5x: iv.filter((x) => x > med * 1.5).length,
              })
            } else setTimeout(wait, 50)
          }
          setTimeout(wait, 50)
        })
    },
  }
}, TAIL)

const rows = []
async function act(id, direction, use) {
  const box = await win.locator(`[data-testid="${id}"]`).boundingBox()
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await sleep(250)
  await win.evaluate(() => window.__phase.arm())
  await win.mouse.down()
  await win.mouse.up()
  const r = await win.evaluate(() => window.__phase.done())
  rows.push({ theme: THEME, page: PAGE, tab: id.includes('lyrics') ? 'lyrics' : 'queue', direction, use, ...r })
  await sleep(400)
}
for (const id of ['player-queue-button', 'player-lyrics-button']) {
  for (let i = 0; i < N; i++) {
    await act(id, 'open', i === 0 ? 'first' : 'repeat')
    await act(id, 'close', i === 0 ? 'first' : 'repeat')
  }
}
for (const r of rows) console.log(JSON.stringify(r))
const summary = {}
for (const r of rows) {
  const k = `${r.tab}/${r.direction}/${r.use}`
  ;(summary[k] ??= []).push(r)
}
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
for (const [k, list] of Object.entries(summary)) {
  const f = (key) => med(list.map((x) => x[key] ?? NaN).filter(Number.isFinite))
  console.log(
    `SUMMARY ${THEME} ${PAGE} ${k}: n=${list.length} shown ${f('shown')} ms, slideRun ${f('slideRun')}, slideEnd ${f('slideEnd')}, pageEnd ${f('pageEnd')}, settled ${f('settled')}, maxInterval ${f('maxInterval')}, over1.5x ${f('over1_5x')}, gridWrites ${f('gridWrites')}`,
  )
}
await s.close()
process.exit(0)
