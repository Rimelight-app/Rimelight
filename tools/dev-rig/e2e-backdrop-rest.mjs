// The fullscreen player's moving background rests while the song is paused
// (0.8.3) and goes on from the same place:
//   - playing it moves, about 30 pictures a second, as ever;
//   - paused it comes to a stop within a second: nothing is drawn, and it asks
//     for no picture any more;
//   - playing again: no jump, however long the pause was;
//   - paused, another song's cover still fades in, and a new window size is
//     drawn; opened while paused it is there;
//   - with less motion it never moves, playing or not.
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-backdrop-rest.mjs
import path from 'node:path'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
// Two albums with different covers.
const found = (await api('search3', { query: '', songCount: 200 })).searchResult3.song.filter((x) => x.duration >= 50 && x.coverArt)
const songs = []
for (const x of found) if (!songs.some((y) => y.albumId === x.albumId)) songs.push(x)

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-backdrop'), fresh: true })
const { win } = s
await win.evaluate(
  ([list, theme]) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    if (theme) window.__cp.theme.getState().setTheme(theme)
    // How often it is painted: only the backdrop draws discs of the cover
    // into a canvas this wide.
    window.__paints = 0
    const fill = CanvasRenderingContext2D.prototype.fillRect
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      if (x === 0 && y === 0 && this.globalAlpha === 1 && this.canvas.dataset.testid === 'fullscreen-backdrop') window.__paints++
      return fill.call(this, x, y, w, h)
    }
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(true)
  },
  [songs, process.env.THEME],
)
await sleep(1500)
const open = async (on) => {
  await win.evaluate(
    ([v, b]) => {
      if (v) document.querySelector(b).click()
      else window.__cp.player.getState().fullscreen.setIsFullscreen(false)
    },
    [on, FULLSCREEN],
  )
  await sleep(1500)
}
const playing = (on) => win.evaluate((v) => window.__cp.player.getState().actions.setPlayingState(v), on)
/** How often it is painted in `ms`. */
const paints = (ms) =>
  win.evaluate(async (ms) => {
    const from = window.__paints
    await new Promise((r) => setTimeout(r, ms))
    return window.__paints - from
  }, ms)
const picture = () => win.evaluate(() => {
  const c = document.querySelector('[data-testid=fullscreen-backdrop]')
  return [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data]
})
/** The largest and the mean difference of two pictures, of 255. */
const apart = (a, b) => {
  if (a.length !== b.length) return { most: 255, mean: 255 }
  let most = 0
  let sum = 0
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i])
    if (d > most) most = d
    sum += d
  }
  return { most, mean: sum / a.length }
}
const say = (d) => `at most ${d.most}, mean ${d.mean.toFixed(2)} of 255`
try {
  await open(true)
  await sleep(1500)
  const p = await paints(2000)
  check('playing: it moves, about 30 pictures a second', p >= 40 && p <= 64, `${p} in 2 s`)
  let from = await picture()
  await sleep(3000)
  const usual = apart(from, await picture())
  check('that can be seen', usual.mean > 0.5, `3 s: ${say(usual)}`)

  await playing(false)
  await sleep(1200)
  from = await picture()
  const rest = await paints(5000)
  const still = apart(from, await picture())
  check('paused: it rests, nothing is drawn', rest === 0 && still.most === 0, `${rest} in 5 s`)
  // Nobody asks for pictures either: 1 is this script's own.
  const asks = await win.evaluate(async () => {
    const raf = window.requestAnimationFrame
    let n = 0
    window.requestAnimationFrame = (f) => {
      n++
      return raf.call(window, f)
    }
    await new Promise((r) => setTimeout(r, 2000))
    window.requestAnimationFrame = raf
    return n
  })
  check('and asks for no pictures', asks < 5, `${asks} in 2 s`)

  // On from there: the first pictures after the pause, next to the last before.
  await sleep(3000)
  await playing(true)
  await win.waitForFunction((n) => window.__paints > n + 2, await win.evaluate(() => window.__paints), { timeout: 5000 })
  const on = apart(from, await picture())
  check('playing again: it goes on from the same place', on.mean < usual.mean / 3 && on.most < usual.most, say(on))
  const again = await paints(2000)
  check('and moves as before', again >= 40 && again <= 64, `${again} in 2 s`)

  // While it rests: a new cover, a new size.
  await playing(false)
  await sleep(1200)
  from = await picture()
  await win.evaluate(() => {
    const a = window.__cp.player.getState().actions
    a.playNextSong()
    a.setPlayingState(false)
  })
  await sleep(2500)
  const cover = await picture()
  check('another song while paused: its cover comes', apart(from, cover).mean > 3, say(apart(from, cover)))
  const after = await paints(2000)
  check('and then it rests again', after === 0, `${after} in 2 s`)
  const wide = await win.evaluate(() => document.querySelector('[data-testid=fullscreen-backdrop]').height)
  const bw = await s.app.browserWindow(win)
  await bw.evaluate((w) => w.setSize(1440, 700))
  await sleep(900)
  const size = await win.evaluate(() => document.querySelector('[data-testid=fullscreen-backdrop]').height)
  const low = await picture()
  const bright = low.reduce((a, b, i) => (i % 4 === 3 ? a : a + b), 0) / low.length
  check('another window size while paused: drawn', size < wide && bright > 1, `${wide} → ${size} high, mean ${bright.toFixed(0)}`)

  await open(false)
  await open(true)
  await sleep(800)
  const there = await picture()
  const lit = there.reduce((a, b, i) => (i % 4 === 3 ? a : a + b), 0) / there.length
  const q = await paints(1500)
  check('opened while paused: it is there and rests', lit > 1 && q === 0, `mean ${lit.toFixed(0)}, ${q} pictures`)

  await playing(true)
  await win.evaluate(() => window.__cp.effects.getState().setReduceEffects(true))
  await sleep(800)
  const reduced = await paints(2000)
  check('Reduce visual effects: never moves', reduced === 0, `${reduced} in 2 s`)
  await win.evaluate(() => window.__cp.effects.getState().setReduceEffects(false))
  await sleep(800)
  const back = await paints(2000)
  check('switched off: moves again', back >= 40, `${back} in 2 s`)
  check('no page errors', s.errors.length === 0, s.errors.join(' | '))
} catch (e) {
  check('ran to the end', false, String(e.stack ?? e).slice(0, 500))
}
await s.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
