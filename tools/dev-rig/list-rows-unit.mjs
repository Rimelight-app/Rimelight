// The lists of 0.8.0: which rows are drawn (src/app/components/list/rows.ts),
// and what a table shows in which order (records.ts). In the app:
// e2e-lists.mjs. Usage: node tools/dev-rig/list-rows-unit.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const load = (f) =>
  import(pathToFileURL(path.join(root, 'src/app/components/list', f)).href)
const { moveRows, poolSize, rowsInView } = await load('rows.ts')
const {
  byNumber,
  byText,
  entriesOf,
  nextSort,
  placesAfter,
  tableOrder,
  withDiscs,
} = await load('records.ts')
const { queueAutoScroll, queueDragPosition } = await load(
  '../fullscreen/queue-drag.ts',
)
let n = 0
const t = (name, fn) => {
  try {
    fn()
    n++
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const R = { count: 1000, size: 56, ahead: 10, behind: 3 }
const H = 900
const NONE = { first: 0, last: -1 }
const POOL = poolSize(H, R)
const covers = (w, top, rules = R) => {
  const seen = rowsInView({ top, height: H }, rules)
  return w.first <= seen.first && w.last >= seen.last
}

t('the first rows are drawn at the top, as many as the pool', () => {
  const w = moveRows(NONE, { top: 0, height: H, speed: 0 }, R)
  assert.deepEqual(w, { first: 0, last: POOL - 1 })
})
t('a long scroll at any speed always covers the view, with one pool', () => {
  for (const speed of [0.5, 2.5, 10, 30]) {
    let w = moveRows(NONE, { top: 0, height: H, speed: 0 }, R)
    for (const dir of [1, -1]) {
      for (
        let top = dir > 0 ? 0 : 50_000;
        dir > 0 ? top < 50_000 : top >= 0;
        top += dir * speed * 16
      ) {
        w = moveRows(w, { top, height: H, speed: dir * speed }, R)
        assert.ok(covers(w, top), `${speed} px/ms at ${top}`)
        assert.equal(w.last - w.first + 1, POOL)
      }
    }
  }
})
t('it moves one row at a time while the scroll is steady', () => {
  let w = moveRows(NONE, { top: 0, height: H, speed: 0 }, R)
  w = moveRows(w, { top: 40, height: H, speed: 2.5 }, R)
  let most = 0
  for (let top = 80; top < 20_000; top += 40) {
    const next = moveRows(w, { top, height: H, speed: 2.5 }, R)
    most = Math.max(most, next.first - w.first)
    w = next
  }
  assert.equal(most, 1)
})
t('the faster it goes, the more rows are ready ahead', () => {
  const at = (speed) => {
    let w = { first: 90, last: 90 + POOL - 1 }
    for (let i = 0; i < 20; i++)
      w = moveRows(w, { top: 100 * 56, height: H, speed }, R)
    return w.last - rowsInView({ top: 100 * 56, height: H }, R).last
  }
  assert.equal(at(1), R.ahead)
  assert.equal(at(100), POOL - 17, 'all spare rows, none behind')
  const once = moveRows(
    { first: 97, last: 97 + POOL - 1 },
    { top: 100 * 56, height: H, speed: -5 },
    R,
  )
  assert.ok(
    once.first <= 100 - 5000 / 10 / 56,
    'at once as far as it gets in 100 ms',
  )
})
t('turning round moves the reserve over in small steps', () => {
  let w = moveRows(NONE, { top: 0, height: H, speed: 0 }, R)
  for (let top = 0; top < 5_000; top += 40)
    w = moveRows(w, { top, height: H, speed: 2.5 }, R)
  let most = 0
  for (
    let top = 4_960, speed = 0.2;
    top > 3_000;
    top -= speed * 16, speed = Math.min(2.5, speed + 0.2)
  ) {
    const next = moveRows(w, { top, height: H, speed: -speed }, R)
    most = Math.max(most, w.first - next.first)
    assert.ok(covers(next, top))
    w = next
  }
  assert.ok(most > 0 && most <= 3, `${most} rows in one step`)
})
t('a jump draws the rows of the new place', () => {
  const w = moveRows(
    { first: 0, last: POOL - 1 },
    { top: 40_000, height: H, speed: 0 },
    R,
  )
  assert.ok(covers(w, 40_000))
})
t('it ends with the last row, and a short list has all of its rows', () => {
  const end = R.count * R.size - H
  const w = moveRows(
    { first: 0, last: POOL - 1 },
    { top: end, height: H, speed: 5 },
    R,
  )
  assert.equal(w.last, R.count - 1)
  for (const count of [0, 1, 5, POOL]) {
    const all = moveRows(NONE, { top: 0, height: H, speed: 0 }, { ...R, count })
    assert.equal(all.last - all.first + 1, count)
  }
})
t('a list that got shorter shows its new end', () => {
  const w = moveRows(
    { first: 900, last: 900 + POOL - 1 },
    { top: 800 * 56, height: H, speed: 0 },
    { ...R, count: 300 },
  )
  assert.equal(w.last, 299)
})
t('no more than the pool, however long the list', () => {
  const w = moveRows(
    NONE,
    { top: 0, height: H, speed: 0 },
    { ...R, count: 1_000_000 },
  )
  assert.ok(w.last - w.first + 1 < 40)
})

const songs = [
  { id: 'a', title: 'Zebra', plays: 3, discNumber: 1 },
  { id: 'b', title: 'apple', plays: undefined, discNumber: 1 },
  { id: 'c', title: 'Mango', plays: 3, discNumber: 2 },
  { id: 'd', title: undefined, plays: 7, discNumber: 2 },
]
const columns = [
  { id: 'title', sort: byText((s) => s.title), text: (s) => s.title },
  { id: 'plays', sort: byNumber((s) => s.plays, -1) },
  { id: 'length', sort: byNumber((s) => s.plays) },
]
const ids = (o) =>
  tableOrder(songs, columns, o)
    .map((i) => songs[i].id)
    .join('')
t('without an order it is the page’s own', () => assert.equal(ids({}), 'abcd'))
t(
  'by text as the language orders it, records without one last, then the other way',
  () => {
    assert.equal(ids({ sort: { id: 'title', desc: false } }), 'bcad')
    assert.equal(ids({ sort: { id: 'title', desc: true } }), 'dacb')
  },
)
t('by number: equal ones keep their order, up and down', () => {
  assert.equal(ids({ sort: { id: 'plays', desc: false } }), 'bacd')
  assert.equal(ids({ sort: { id: 'plays', desc: true } }), 'dacb')
  assert.equal(ids({ sort: { id: 'length', desc: false } }), 'acdb')
})
t('the search looks for a part of the text, in any case', () => {
  assert.equal(ids({ search: { id: 'title', text: 'AN' } }), 'c')
  assert.equal(ids({ search: { id: 'title', text: '' } }), 'abcd')
  assert.equal(
    ids({
      search: { id: 'title', text: 'e' },
      sort: { id: 'title', desc: false },
    }),
    'ba',
  )
})
t('a title: up, down, the page’s own order; another title: up', () => {
  let s = nextSort(undefined, 'title')
  assert.deepEqual(s, { id: 'title', desc: false })
  s = nextSort(s, 'title')
  assert.deepEqual(s, { id: 'title', desc: true })
  assert.equal(nextSort(s, 'title'), undefined)
  assert.deepEqual(nextSort(s, 'plays'), { id: 'plays', desc: false })
})
t('several discs have titles, one disc has none', () => {
  assert.deepEqual(withDiscs(songs, [0, 1, 2, 3]), [
    { disc: 1 },
    { place: 0 },
    { place: 1 },
    { disc: 2 },
    { place: 2 },
    { place: 3 },
  ])
  assert.deepEqual(withDiscs(songs.slice(0, 2), [0, 1]), [
    { place: 0 },
    { place: 1 },
  ])
  assert.deepEqual(withDiscs([{}, {}], [0, 1]), [{ place: 0 }, { place: 1 }])
})

// ---- a list that can be put in another order (0.8.2)
const split = (s) => s.split('')
t(
  'entries stay the same while the list says the same, and go with a move',
  () => {
    const a = entriesOf(split('abcb'), [])
    assert.equal(entriesOf(split('abcb'), a), a)
    // The first b dragged behind the second one: each keeps its own.
    const moved = [a[0], a[2], a[3], a[1]]
    assert.equal(entriesOf(split('acbb'), a, moved), moved)
    // The move didn't come: something else did.
    const other = entriesOf(split('cabb'), a, moved)
    assert.deepEqual(
      other.map((e) => a.indexOf(e)),
      [2, 0, 1, 3],
    )
    const more = entriesOf(split('abxb'), a)
    assert.deepEqual(
      more.map((e) => a.indexOf(e)),
      [0, 1, -1, 3],
    )
  },
)
t('the selected places after another order; after other songs: none', () => {
  const a = entriesOf(split('abcb'), [])
  const b = [a[3], a[0], a[2], a[1]]
  assert.deepEqual(placesAfter([0, 3], a, b), [1, 0])
  assert.deepEqual(placesAfter([], a, b), [])
  assert.equal(placesAfter([0], a, entriesOf(split('abc'), a)), null)
  assert.equal(placesAfter([0], a, entriesOf(split('abcx'), a)), null)
})
t('dragging in a list further down a page', () => {
  const list = { count: 20, row: 56, viewportHeight: 500 }
  const end = 20 * 56 - 500
  const step = (scrollTop, speed) =>
    queueAutoScroll({ ...list, scrollTop, speed })
  // The list still begins 200 px below the free part: down, never up.
  assert.equal(step(-200, 30), -170)
  assert.equal(step(-200, -30), -200)
  assert.equal(step(10, -30), 0)
  assert.equal(step(end - 10, 30), end)
  // A short one ends before the free part does.
  const short = { ...list, count: 5 }
  assert.equal(queueAutoScroll({ ...short, scrollTop: -400, speed: 30 }), -370)
  assert.equal(
    queueAutoScroll({ ...short, scrollTop: -230, speed: 30 }),
    5 * 56 - 500,
  )
  // The dragged row stays between the first song and the last one in view.
  const drag = (clientY, scrollTop) =>
    queueDragPosition({
      ...list,
      from: 2,
      clientY,
      startY: 300,
      scrollTop,
      startScroll: scrollTop,
    })
  assert.deepEqual(drag(-500, -200), { offset: -112, to: 0 })
  assert.deepEqual(drag(2000, -200), { offset: 300 - 56 - 112, to: 4 })
})
console.log(`${n} passed`)
