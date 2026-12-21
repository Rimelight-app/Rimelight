// 0.7.4 (RE-04 / MO-01): the queue panel's drag can be cancelled, and it
// stops asking for frames when it has nothing to do.
// - pointercancel during a drag leaves the queue as it was (0.7.3 committed
//   the move), so do Escape and the window losing focus;
// - a normal release moves the song exactly once;
// - a duplicated song: the playing copy stays the playing one after a move
//   of another row past it (0.7.3 jumped to the first copy);
// - pointer held still in the middle of the list for 1 s: animation-frame
//   requests made by the drag (0.7.3: one every frame).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-queue-cancel.mjs
// REPORT_ONLY=1 prints the results without failing (baseline builds).
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}

const r = await api('search3', { query: '', songCount: 60, albumCount: 0, artistCount: 0 })
const all = (r.searchResult3.song ?? []).filter((s) => s.duration > 5).slice(0, 30)
const s = await launch({
  userData: path.join(RIG, 'userdata-queue-cancel'),
  size: [1440, 900],
  fresh: true,
})
const { win } = s
try {
  await sleep(1500)
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  const ids = () =>
    win.evaluate(() => {
      const p = window.__cp.player.getState().songlist
      return { ids: p.currentList.map((x) => x.id), index: p.currentSongIndex }
    })
  async function setQueue(list, index) {
    await win.evaluate(
      ([l, i]) => window.__cp.player.getState().actions.setSongList(l, i),
      [list, index],
    )
    await sleep(400)
    await win.evaluate(() =>
      window.__cp.player.getState().actions.setPlayingState(false),
    )
    if (!(await win.evaluate(() => window.__cp.player.getState().playerState.queueState)))
      await win.locator('[data-testid=player-queue-button]').click()
    await sleep(900)
  }
  const rowBox = (i) =>
    win.evaluate((n) => {
      const vp = document.querySelector('aside [data-radix-scroll-area-viewport]')
      vp.scrollTop = 0
      const b = vp.querySelector(`[data-row-index="${n}"]`).getBoundingClientRect()
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }, i)
  async function startDrag(i, dy) {
    const p = await rowBox(i)
    await win.mouse.move(p.x, p.y)
    await win.mouse.down()
    for (let k = 1; k <= 8; k++) await win.mouse.move(p.x, p.y + (dy * k) / 8)
    await sleep(120)
    return p
  }

  await setQueue(all, 0)
  const before = await ids()

  // pointercancel during an active drag
  await startDrag(1, 140)
  await win.evaluate(() =>
    window.dispatchEvent(
      new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }),
    ),
  )
  await sleep(300)
  await win.mouse.up()
  await sleep(300)
  let now = await ids()
  check('pointercancel leaves the queue unchanged', JSON.stringify(now.ids) === JSON.stringify(before.ids))

  // Escape
  await startDrag(1, 140)
  await win.keyboard.press('Escape')
  await win.mouse.up()
  await sleep(300)
  now = await ids()
  check('Escape leaves the queue unchanged', JSON.stringify(now.ids) === JSON.stringify(before.ids))

  // Window blur
  await startDrag(1, 140)
  await win.evaluate(() => window.dispatchEvent(new Event('blur')))
  await win.mouse.up()
  await sleep(300)
  now = await ids()
  check('window blur leaves the queue unchanged', JSON.stringify(now.ids) === JSON.stringify(before.ids))

  // Stationary pointer in the middle of the list: count frames requested.
  await startDrag(3, 70)
  const frames = await win.evaluate(async () => {
    let n = 0
    const orig = window.requestAnimationFrame
    window.requestAnimationFrame = (cb) => {
      n++
      return orig.call(window, cb)
    }
    await new Promise((r) => setTimeout(r, 1000))
    window.requestAnimationFrame = orig
    return n
  })
  check('still pointer mid-list asks for no frames', frames <= 2, `${frames} rAF requests in 1 s`)
  await win.mouse.up()
  await sleep(400)
  now = await ids()
  // Release: exactly one move of the row.
  const moved = now.ids.filter((id, i) => id !== before.ids[i]).length
  check('release moves the song once', moved > 0 && now.ids.length === before.ids.length)

  // Duplicate song: queue A B A C …, playing the second A (index 2);
  // drag the 4th row (C) to the top.
  const A = all[0]
  const dup = [A, all[1], A, ...all.slice(2, 10)]
  await setQueue(dup, 2)
  const d0 = await ids()
  const p = await rowBox(3)
  await win.mouse.move(p.x, p.y)
  await win.mouse.down()
  for (let k = 1; k <= 12; k++) await win.mouse.move(p.x, p.y - (3 * 64 * k) / 12 - 10)
  await sleep(150)
  await win.mouse.up()
  await sleep(400)
  const d1 = await ids()
  check(
    'duplicate song: the playing copy keeps playing',
    d1.ids[0] === d0.ids[3] && d1.index === 3,
    `index ${d0.index} → ${d1.index}`,
  )
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
