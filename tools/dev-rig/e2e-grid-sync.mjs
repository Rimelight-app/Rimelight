// 0.7.4 (SB-03 / RE-05): the album grid and the right-hand panel.
// 1. While the panel slides, the cards must take the page's new width in
//    the same frame: in each frame's ResizeObserver broadcast (after layout,
//    before paint) the gap between the page's content edge and the last
//    card's right edge must stay what it is at rest. 0.7.3 wrote the width
//    one frame later (ResizeObserver → rAF).
//    Each theme starts on a freshly opened Albums page; then (3) the theme is
//    switched on the same page and the panel opened again: the grid must
//    still follow (0.7.3 kept observing the other theme's element).
// 2. Scroll position: scroll down, leave, come back (restored); scroll to the
//    top, leave, come back: the top (0.7.3 restored the old position).
// Both themes, Albums at 1600×900. Usage (from tools/dev-rig):
//   perf/xrun.sh node e2e-grid-sync.mjs        REPORT_ONLY=1 for baselines
import path from 'node:path'
import { api, go, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const s = await launch({
  userData: path.join(RIG, 'userdata-grid-sync'),
  fresh: true,
  size: [1600, 900],
})
const { win } = s
try {
async function measure(label) {
    for (const dir of ['open', 'close']) {
      const r = await win.evaluate(async () => {
        const vp = document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]')
        const page = document.querySelector('.lg-page') || vp
        const gap = () => {
          const cards = [...vp.querySelectorAll('[data-testid=card-image]')]
          const pool = cards.length ? cards : [...vp.querySelectorAll('a[href*="/library/albums/"]')]
          if (!pool.length) return NaN
          const right = Math.max(...pool.map((c) => c.getBoundingClientRect().right))
          const pr = page.getBoundingClientRect()
          const pad = parseFloat(getComputedStyle(page).paddingRight) || 0
          return pr.right - pad - right
        }
        const before = gap()
        const out = []
        // In-frame reads: this observer was created after the grid's, so in
        // each frame's ResizeObserver broadcast it runs right after the
        // grid's callback, after layout and before paint. A read outside the
        // frame (rAF, a task) can sample the transition at another time.
        const watched = document.querySelector('.lg-page') || vp
        const ro = new ResizeObserver(() => out.push(gap()))
        ro.observe(watched)
        document.querySelector('[data-testid=player-queue-button]').click()
        await new Promise((r) => setTimeout(r, 1200))
        ro.disconnect()
        const rest = gap()
        const dev = out.filter(Number.isFinite).map((g) => Math.abs(g - rest))
        return {
          before: +before.toFixed(1),
          rest: +rest.toFixed(1),
          frames: dev.length,
          lagFrames: dev.filter((d) => d > 1.5).length,
          maxDev: +Math.max(0, ...dev).toFixed(1),
          series: out.map((g) => Math.round(g)),
        }
      })
      if (process.env.DEBUG) console.log(label, dir, r.before, r.rest, JSON.stringify(r.series))
      check(
        `${label} ${dir}: cards follow the page width in the same frame`,
        Number.isFinite(r.rest) && r.lagFrames === 0,
        `${r.lagFrames}/${r.frames} frames off by >1.5 px, max ${r.maxDev} px`,
      )
    }
  }
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
  }, songs)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await go(win, '/library/albums', 3500)
    await go(win, '/', 1200)
    await go(win, '/library/albums', 3500)
    await measure(theme)

    // Scroll restoration, including a return to the top.
    const scrollTo = (y) =>
      win.evaluate((top) => {
        document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop = top
      }, y)
    const scrollNow = () =>
      win.evaluate(() => document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop)
    await scrollTo(3000)
    await sleep(700)
    await go(win, '/', 1500)
    await go(win, '/library/albums', 2500)
    const restored = await scrollNow()
    check(`${theme}: deep position restored`, Math.abs(restored - 3000) < 400, `${restored}`)
    await scrollTo(0)
    await sleep(700)
    await go(win, '/', 1500)
    await go(win, '/library/albums', 2500)
    const top = await scrollNow()
    check(`${theme}: a return to the top is restored as the top`, top < 5, `${top}`)
  }
  // 3. Theme switched while on Albums (now Liquid Glass): back to Glass on
  // the same page, then the panel again.
  await win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
  await sleep(1500)
  await measure('liquid-glass → glass on the same page')
  // Mounted in Glass (fresh page), then switched to Liquid Glass in place.
  await go(win, '/', 1200)
  await go(win, '/library/albums', 3500)
  await win.evaluate(() => window.__cp.theme.getState().setTheme('liquid-glass'))
  await sleep(1500)
  await measure('glass-mounted → liquid-glass on the same page')
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
