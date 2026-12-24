// 0.7.4 (GL-01): the floating album title bar in Glass.
// - Settled opacities at 0, 30, 165, 232.5 and 300 px of scroll on a long
//   album: bar 0/0/.5/.75/1, its content 0/0/0/.5/1, and back up again.
// - While the page geometry stays the same, scrolling reads no element
//   heights (0.7.3 read three per scroll event).
// - A shorter album: hidden, or at the fade for how far it scrolls.
// - Liquid Glass installs no scroll work for it (the bar isn't there).
// - Songs in Liquid Glass: while the column titles are pinned, the rows don't
//   show through them (0.7.1–0.7.5: they did, a space in the CSS).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-sticky-title.mjs
// REPORT_ONLY=1 prints the results without failing (baseline builds).
import path from 'node:path'
import { findAlbum, go, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const near = (a, b) => Math.abs(a - b) < 0.02

const s = await launch({
  userData: path.join(RIG, 'userdata-sticky-title'),
  fresh: true,
  size: [1440, 900],
})
const { win } = s
try {
  await win.evaluate(() => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.theme.getState().setTheme('glass')
  })
  const big = await findAlbum('Big Album')
  await go(win, `/library/albums/${big.id}`, 3000)
  const at = async (y) => {
    await win.evaluate((top) => {
      document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop = top
    }, y)
    await sleep(500)
    return win.evaluate(() => {
      const inner = [...document.querySelectorAll('.glass-blur.h-\\[64px\\]')].at(-1)
      if (!inner) return null
      const bar = inner.parentElement
      return {
        bar: Number(getComputedStyle(bar).opacity),
        content: Number(getComputedStyle(inner.firstElementChild).opacity),
        pointer: getComputedStyle(bar).pointerEvents,
      }
    })
  }
  const want = [
    [0, 0, 0],
    [30, 0, 0],
    [165, 0.5, 0],
    [232.5, 0.75, 0.5],
    [300, 1, 1],
  ]
  for (const pass of ['down', 'up']) {
    const order = pass === 'down' ? want : [...want].reverse()
    for (const [y, b, c] of order) {
      const got = await at(y)
      check(
        `${pass} ${y} px: bar ${b}, content ${c}`,
        got && near(got.bar, b) && near(got.content, c) && (b === 0) === (got.pointer === 'none'),
        got ? `${got.bar.toFixed(3)}/${got.content.toFixed(3)} ${got.pointer}` : 'no bar',
      )
    }
  }
  // The cover makes the row (part B of 0.8.0 lost 3 px of it).
  const rows = await win.evaluate(() => [...document.querySelectorAll('[data-test-id=table-row]')].slice(0, 8).map((r) => r.offsetHeight))
  check('every row of the table is 56 px high', rows.length > 3 && rows.every((h) => h === 56), rows.join(' '))

  // Height reads during 40 scroll steps with stable geometry.
  const reads = await win.evaluate(async () => {
    const vp = document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]')
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    let n = 0
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        n++
        return desc.get.call(this)
      },
    })
    for (let i = 0; i < 40; i++) {
      vp.scrollTop = 20 + i * 8
      await new Promise((r) => requestAnimationFrame(r))
    }
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', desc)
    return n
  })
  check('no height reads while scrolling with stable geometry', reads === 0, `${reads} offsetHeight reads in 40 scroll steps`)

  // A shorter album, scrolled as far as it goes: the bar is either hidden
  // (page too short to scroll past its art) or at the fade for that position.
  const short = await findAlbum('Fault Test')
  await go(win, `/library/albums/${short.id}`, 2500)
  const got = await at(400)
  const top = await win.evaluate(
    () => document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop,
  )
  const fade = Math.min(1, Math.max(0, (top - 30) / 270))
  check(
    'shorter album: bar at the fade for its scroll, or hidden',
    !got || got.bar === 0 || near(got.bar, fade),
    got ? `${got.bar} at ${top} px` : 'no bar',
  )

  await win.evaluate(() => window.__cp.theme.getState().setTheme('liquid-glass'))
  await go(win, `/library/albums/${big.id}`, 3000)
  const liquidBar = await win.evaluate(() => document.querySelectorAll('.glass-blur.h-\\[64px\\]').length)
  check('Liquid Glass renders no floating title bar', liquidBar === 0)
  await go(win, '/library/songs', 2500)
  for (const [y, want] of [[0, 0], [600, 1], [0, 0]]) {
    await at(y)
    const cover = await win.evaluate(() =>
      [...document.querySelectorAll('.lg-table-band, .lg-table-bg')].map((e) => Number(getComputedStyle(e).opacity)),
    )
    check(
      `Liquid Glass, Songs at ${y} px: the column titles ${want ? 'cover the rows' : 'lie on the table'}`,
      cover.length === 2 && cover.every((o) => o === want),
      cover.join('/'),
    )
  }
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
