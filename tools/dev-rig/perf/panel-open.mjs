// The right-hand panel's opening (0.7.1): for each open, the longest frame in
// the first 150 ms after the click (where the slide starts) and in the whole
// 300 ms slide, and the main-thread work of the click's frame. Opens the
// Queue and the Lyrics panel N times each on a page.
// Usage (from tools/dev-rig): THEME=liquid-glass PAGE=albums|playlist|home N=6
//   perf/xrun.sh node perf/panel-open.mjs
import { findPlaylist, launch, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const N = Number(process.env.N || 6)
const s = await launch({
  userData: `${RIG}/userdata-panel-open-${THEME}`,
  size: [1600, 900],
})
const { win } = s
await win
  .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  .catch(() => {})
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
const p10k = await findPlaylist('Big Playlist 10000')
const page = {
  albums: '/library/albums',
  playlist: `/library/playlists/${p10k.id}`,
  home: '/',
}[process.env.PAGE || 'albums']
await win.evaluate((h) => (window.location.hash = h), page)
await sleep(4000)

const results = []
for (let i = 0; i < 2 * N; i++) {
  const id = i % 2 ? 'player-lyrics-button' : 'player-queue-button'
  const box = await win.locator(`[data-testid="${id}"]`).boundingBox()
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await sleep(300)
  // Frame intervals from the click on, for 450 ms.
  const run = win.evaluate(
    () =>
      new Promise((res) => {
        const iv = []
        let last = performance.now()
        const t0 = last
        const tick = (t) => {
          iv.push([t - t0, t - last])
          last = t
          if (t - t0 < 450) requestAnimationFrame(tick)
          else res(iv)
        }
        requestAnimationFrame(tick)
      }),
  )
  await win.mouse.down()
  await win.mouse.up()
  const iv = await run
  const first = Math.max(...iv.filter(([at]) => at <= 150).map(([, d]) => d))
  const all = Math.max(...iv.filter(([at]) => at <= 450).map(([, d]) => d))
  results.push({ first: Math.round(first), all: Math.round(all) })
  await sleep(500)
  await win.mouse.down()
  await win.mouse.up()
  await sleep(700)
}
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
console.log(
  `${THEME} ${process.env.PAGE || 'albums'}: longest frame in the first 150 ms: median ${med(results.map((r) => r.first))} ms, worst ${Math.max(...results.map((r) => r.first))} ms; in the slide: median ${med(results.map((r) => r.all))} ms`,
)
console.log(JSON.stringify(results))
await s.close()
process.exit(0)
