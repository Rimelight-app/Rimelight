// Queue panel: dragging a song past the top or bottom of the list (0.6.8).
// For a short queue (fits the panel) and a long one (scrolls), slow and fast,
// past the top and past the bottom: while the pointer is held beyond the
// edge, every frame sampled must show the list (rows filling the panel, no
// empty panel), the dragged row visible inside the panel, and the list no
// taller than its songs; on release the song is first / last.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-queue-drag.mjs [shots dir]
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const shots = process.argv[2] || path.join(RIG, 'shots', 'queue-drag')
fs.mkdirSync(shots, { recursive: true })

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

// All rig songs (about 44), for the long queue.
const r = await api('search3', { query: '', songCount: 200, albumCount: 0, artistCount: 0 })
const all = (r.searchResult3.song ?? []).filter((s) => s.duration > 5)
if (all.length < 25) {
  console.log(`FAIL  only ${all.length} rig songs`)
  process.exit(1)
}

const s = await launch({ userData: path.join(RIG, 'userdata-queue-drag'), size: [1440, 900] })
const { win } = s
await sleep(1500)

const state = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return { ids: p.songlist.currentList.map((x) => x.id), current: p.songlist.currentSong.id }
  })

async function setQueue(songs, index) {
  await win.evaluate(
    ([list, i]) => {
      window.__cp.player.getState().actions.setSongList(list, i)
    },
    [songs, index],
  )
  await sleep(500)
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  if (!(await win.evaluate(() => window.__cp.player.getState().playerState.queueState)))
    await win.locator('[data-testid=player-queue-button]').click()
  await sleep(900)
}

// What the panel shows right now.
const sample = () =>
  win.evaluate(() => {
    const vp = document.querySelector('aside [data-radix-scroll-area-viewport]')
    if (!vp) return null
    const box = vp.getBoundingClientRect()
    const rows = [...vp.querySelectorAll('[data-row-index]')]
    const visible = rows.filter((el) => {
      const b = el.getBoundingClientRect()
      return b.bottom > box.top + 4 && b.top < box.bottom - 4
    })
    const dragged = vp.querySelector('[data-dragging]')
    const db = dragged?.getBoundingClientRect()
    const content = vp.firstElementChild?.firstElementChild
    return {
      visible: visible.length,
      dragged: !!dragged,
      draggedInside: !!db && db.bottom > box.top + 8 && db.top < box.bottom - 8,
      scrollHeight: vp.scrollHeight,
      listHeight: content ? content.getBoundingClientRect().height : 0,
      scrollTop: vp.scrollTop,
      clientHeight: vp.clientHeight,
      // Rows drawn on top of each other (other than the dragged one).
      overlaps: (() => {
        const ys = visible.filter((el) => !el.hasAttribute('data-dragging')).map((el) => Math.round(el.getBoundingClientRect().top))
        return ys.length - new Set(ys).size
      })(),
    }
  })

/**
 * Drags row `from` past the top or bottom of the panel and holds it there.
 * speed: 'slow' (60 steps) or 'fast' (4 steps). Returns the samples taken
 * while held.
 */
async function dragPast(from, where, speed, label) {
  const vp = await win.locator('aside [data-radix-scroll-area-viewport]').boundingBox()
  // Bring the row into view first.
  await win.evaluate((i) => {
    const v = document.querySelector('aside [data-radix-scroll-area-viewport]')
    v.scrollTop = Math.max(0, i * 64 - 2 * 64)
  }, from)
  await sleep(300)
  const row = await win.locator(`aside [data-row-index="${from}"]`).boundingBox()
  const x = row.x + 60
  const y0 = row.y + row.height / 2
  const y1 = where === 'top' ? vp.y - 120 : vp.y + vp.height + 120
  await win.mouse.move(x, y0)
  await win.mouse.down()
  await win.mouse.move(x, y0 + (where === 'top' ? -10 : 10), { steps: 3 })
  await win.mouse.move(x, y1, { steps: speed === 'slow' ? 60 : 4 })
  const samples = []
  // Keep dragging out there (small moves, like a hand) for 2.5 s.
  for (let i = 0; i < 25; i++) {
    await win.mouse.move(x + (i % 2 ? 6 : -6), y1 + (where === 'top' ? -i * 4 : i * 4))
    await sleep(100)
    samples.push(await sample())
    if (i === 12) await win.screenshot({ path: path.join(shots, `${label}-held.png`) })
  }
  await win.mouse.up()
  await sleep(600)
  await win.screenshot({ path: path.join(shots, `${label}-dropped.png`) })
  return samples
}

function checkSamples(samples, count) {
  const cap = Math.floor(samples[0].clientHeight / 64)
  const want = Math.min(count, cap) - 1
  const bad = samples.filter(
    (x) => !x.dragged || !x.draggedInside || x.visible < want || x.scrollHeight > Math.max(x.listHeight, x.clientHeight) + 2 || x.overlaps > 0,
  )
  assert(
    bad.length === 0,
    `${bad.length}/${samples.length} bad frames, e.g. ${JSON.stringify(bad[0])} (want >= ${want} rows)`,
  )
}

const short = all.slice(0, 6)
const long = all.slice(0, 40)

for (const [qname, songs] of [
  ['short', short],
  ['long', long],
]) {
  for (const speed of ['slow', 'fast']) {
    await t(`${qname} queue, ${speed}: drag past the bottom → list stays, row stays, ends last`, async () => {
      await setQueue(songs, 0)
      const before = await state()
      const from = qname === 'short' ? 2 : 9
      const samples = await dragPast(from, 'bottom', speed, `${qname}-${speed}-bottom`)
      const after = await state()
      checkSamples(samples, songs.length)
      assert(after.ids.at(-1) === before.ids[from], `last is ${after.ids.at(-1)}, dragged ${before.ids[from]}`)
      assert(after.ids.length === before.ids.length, 'length changed')
      assert(after.current === before.current, 'playing song changed')
    })
    await t(`${qname} queue, ${speed}: drag past the top → list stays, row stays, ends first`, async () => {
      await setQueue(songs, 0)
      const before = await state()
      const from = qname === 'short' ? 3 : 25
      const samples = await dragPast(from, 'top', speed, `${qname}-${speed}-top`)
      const after = await state()
      checkSamples(samples, songs.length)
      assert(after.ids[0] === before.ids[from], `first is ${after.ids[0]}, dragged ${before.ids[from]}`)
      assert(after.ids.length === before.ids.length, 'length changed')
    })
  }
}

await t('after all that: the list sits at the right height and no rows overlap', async () => {
  await sleep(500)
  const x = await sample()
  assert(x.scrollHeight <= Math.max(x.listHeight, x.clientHeight) + 2, JSON.stringify(x))
  assert(x.overlaps === 0, JSON.stringify(x))
})

await t('no page errors', async () => assert(s.errors.length === 0, s.errors.join(' | ')))
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
