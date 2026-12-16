// Queue panel (0.7.1, Bug 2): while a song is dragged and held at the bottom
// or top edge of a long queue, the list scrolls at the same speed whatever
// the screen's refresh rate. This rig's screen runs at 60 Hz; 200 Hz is
// simulated by running the page's requestAnimationFrame every 5 ms.
// Prints px/s at 60 and 200 Hz, for two depths into the edge zone; passes
// when they agree within 10 %.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-queue-autoscroll.mjs
//   (RIMELIGHT_APP=<an older build> to see how it was before)
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(
      `FAIL  ${name}: ${String(e.message ?? e)
        .split('\n')
        .slice(0, 3)
        .join(' ')}`,
    )
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

const r = await api('search3', {
  query: '',
  songCount: 300,
  albumCount: 0,
  artistCount: 0,
})
const songs = (r.searchResult3.song ?? []).slice(0, 200)
const s = await launch({
  userData: path.join(RIG, 'userdata-queue-autoscroll'),
  size: [1440, 900],
})
const { win } = s
await sleep(1500)
await win.evaluate((list) => {
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await sleep(500)
if (
  !(await win.evaluate(
    () => window.__cp.player.getState().playerState.queueState,
  ))
)
  await win.locator('[data-testid=player-queue-button]').click()
await sleep(1000)

/** Simulated refresh rate: null = the screen's own (60 Hz here). */
async function setHz(hz) {
  await win.evaluate((hz) => {
    if (!window.__realRaf) {
      window.__realRaf = window.requestAnimationFrame.bind(window)
      window.__realCaf = window.cancelAnimationFrame.bind(window)
    }
    if (!hz) {
      window.requestAnimationFrame = window.__realRaf
      window.cancelAnimationFrame = window.__realCaf
      return
    }
    const timers = new Map()
    let id = 0
    window.requestAnimationFrame = (cb) => {
      const n = ++id
      timers.set(
        n,
        setTimeout(() => {
          timers.delete(n)
          cb(performance.now())
        }, 1000 / hz),
      )
      return n
    }
    window.cancelAnimationFrame = (n) => {
      clearTimeout(timers.get(n))
      timers.delete(n)
    }
  }, hz)
}

/** Holds a dragged row `depth` px into the bottom edge zone for 1.5 s. */
async function speedAt(depth) {
  await win.evaluate(() => {
    document.querySelector(
      'aside [data-radix-scroll-area-viewport]',
    ).scrollTop = 0
  })
  await sleep(300)
  const vp = await win
    .locator('aside [data-radix-scroll-area-viewport]')
    .boundingBox()
  const row = await win.locator('aside [data-row-index="1"]').boundingBox()
  const x = row.x + 60
  await win.mouse.move(x, row.y + row.height / 2)
  await win.mouse.down()
  await win.mouse.move(x, row.y + row.height / 2 + 20, { steps: 3 })
  // The edge zone is the last 48 px of the list.
  await win.mouse.move(x, vp.y + vp.height - 48 + depth, { steps: 5 })
  await sleep(300)
  const read = () =>
    win.evaluate(() => [
      performance.now(),
      document.querySelector('aside [data-radix-scroll-area-viewport]')
        .scrollTop,
    ])
  const [t0, y0] = await read()
  await sleep(1500)
  const [t1, y1] = await read()
  await win.keyboard.press('Escape')
  await win.mouse.up()
  await sleep(400)
  return Math.round(((y1 - y0) / (t1 - t0)) * 1000)
}

for (const depth of [12, 36]) {
  const at60 = await speedAt(depth)
  await setHz(200)
  const at200 = await speedAt(depth)
  await setHz(null)
  console.log(
    `      depth ${depth} px: ${at60} px/s at 60 Hz, ${at200} px/s at 200 Hz`,
  )
  await t(
    `held ${depth} px into the edge: the same speed at 60 and 200 Hz`,
    async () => {
      assert(at60 > 0, 'no scrolling at 60 Hz')
      assert(Math.abs(at200 - at60) / at60 <= 0.1, `${at60} vs ${at200} px/s`)
    },
  )
}
await t('no page errors', async () =>
  assert(s.errors.length === 0, s.errors.join(' | ')),
)
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
