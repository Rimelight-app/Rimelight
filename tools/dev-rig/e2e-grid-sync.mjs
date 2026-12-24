// 0.7.4 (SB-03 / RE-05): the album grid and the right-hand panel.
// 1. While the panel slides, the cards must keep up with it: in every frame
//    the last card's right edge must be as far on its way as the panel is on
//    its own. (0.7.3 wrote the width one frame later. Up to 0.7.5 the page's
//    edge moved and this looked at the gap to it; since 0.8.0 the page takes
//    its width at once and the cards glide.)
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
        const panel = document.querySelector('[data-testid=side-panel-queue]').closest('aside')
        const right = () => {
          const cards = [...vp.querySelectorAll('[data-stretch]')].map((c) => c.getBoundingClientRect())
          // Of the rows that are drawn, those in view.
          const seen = cards.filter((c) => c.bottom > 0 && c.top < innerHeight)
          return seen.length ? Math.max(...seen.map((c) => c.right)) : Number.NaN
        }
        /** 0: out of sight, 1: in place. */
        const far = () => {
          const out = document.documentElement.classList.contains('liquid-glass') ? panel.offsetWidth + 24 : 24
          return 1 - new DOMMatrixReadOnly(getComputedStyle(panel).transform).m41 / out
        }
        const from = { p: Math.round(far()), x: right() }
        const seen = []
        document.querySelector('[data-testid=player-queue-button]').click()
        const t0 = performance.now()
        while (performance.now() - t0 < 1200) {
          await new Promise((r) => requestAnimationFrame(r))
          seen.push({ p: far(), x: right() })
        }
        const to = { p: Math.round(far()), x: right() }
        const wants = (p) => from.x + ((p - from.p) / (to.p - from.p)) * (to.x - from.x)
        const dev = seen.map((f) => Math.abs(f.x - wants(f.p)))
        return {
          moved: Math.abs(to.x - from.x),
          frames: seen.filter((f) => f.p > 0.001 && f.p < 0.999).length,
          lagFrames: dev.filter((d) => !(d <= 1.5)).length,
          maxDev: +Math.max(0, ...dev).toFixed(1),
          series: seen.map((f) => Math.round(f.x)),
        }
      })
      if (process.env.DEBUG) console.log(label, dir, r.moved, JSON.stringify(r.series))
      check(
        `${label} ${dir}: the cards go with the panel in every frame`,
        r.moved > 300 && r.frames > 0 && r.lagFrames === 0,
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
