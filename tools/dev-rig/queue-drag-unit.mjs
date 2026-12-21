// Queue panel drag (0.6.8): where the dragged row is drawn and where it would
// land, past the top and bottom of short and long queues
// (src/app/components/fullscreen/queue-drag.ts). The real drag in the app:
// tools/dev-rig/e2e-queue-drag.mjs.
// Usage: node tools/dev-rig/queue-drag-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const {
  queueDragPosition,
  queueAutoScroll,
  queueAutoScrollSpeed,
  queueAutoScrollStep,
} = await import(
  pathToFileURL(path.join(root, 'src/app/components/fullscreen/queue-drag.ts'))
    .href
)

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}

const ROW = 64
const VIEW = 658 // the panel's list at 1440×900
const drag = (o) =>
  queueDragPosition({
    row: ROW,
    viewportHeight: VIEW,
    startScroll: 0,
    scrollTop: 0,
    startY: 500,
    ...o,
  })
// The row's top inside the list.
const rowTop = (o) => o.from * ROW + drag(o).offset

// ---- short queue (6 songs, fits the panel) ----
t('short: a normal drag down by two rows lands two places lower', () => {
  const r = drag({ from: 1, count: 6, clientY: 500 + 2 * ROW })
  assert.equal(r.to, 3)
  assert.equal(r.offset, 2 * ROW)
})
t(
  'short: far past the bottom → last place, row drawn at the last place',
  () => {
    for (const y of [900, 2000, 50_000]) {
      const o = { from: 2, count: 6, clientY: y }
      assert.equal(drag(o).to, 5)
      assert.equal(rowTop(o), 5 * ROW)
    }
  },
)
t('short: far past the top → first place, row drawn at the top', () => {
  for (const y of [100, -500, -50_000]) {
    const o = { from: 3, count: 6, clientY: y }
    assert.equal(drag(o).to, 0)
    assert.equal(rowTop(o), 0)
  }
})
t('short: the row never reaches below the list (the list never grows)', () => {
  for (let y = -3000; y < 3000; y += 37) {
    const o = { from: 2, count: 6, clientY: y }
    assert.ok(rowTop(o) + ROW <= 6 * ROW, `y ${y}: bottom ${rowTop(o) + ROW}`)
    assert.ok(rowTop(o) >= 0)
  }
})

// ---- long queue (40 songs, scrolls) ----
t(
  'long: past the bottom edge the row waits at the bottom of what is visible',
  () => {
    const o = { from: 9, count: 40, clientY: 5000, scrollTop: 300 }
    assert.equal(rowTop(o), 300 + VIEW - ROW)
    // and lands where it is drawn
    assert.equal(drag(o).to, Math.round((300 + VIEW - ROW) / ROW))
  },
)
t('long: past the top edge the row waits at the top of what is visible', () => {
  const o = {
    from: 25,
    count: 40,
    clientY: -5000,
    scrollTop: 900,
    startScroll: 1200,
  }
  assert.equal(rowTop(o), 900)
  assert.equal(drag(o).to, Math.round(900 / ROW))
})
t('long: scrolled to the end, past the bottom → last place', () => {
  const end = 40 * ROW - VIEW
  const o = { from: 9, count: 40, clientY: 5000, scrollTop: end }
  assert.equal(drag(o).to, 39)
  assert.equal(rowTop(o), 39 * ROW)
})
t('long: scrolled to the top, past the top → first place', () => {
  const o = {
    from: 25,
    count: 40,
    clientY: -5000,
    scrollTop: 0,
    startScroll: 1200,
  }
  assert.equal(drag(o).to, 0)
  assert.equal(rowTop(o), 0)
})
t(
  'long: the row is always inside the visible part, wherever the pointer is',
  () => {
    for (const scrollTop of [0, 333, 1000, 40 * ROW - VIEW])
      for (let y = -4000; y < 4000; y += 53) {
        const o = {
          from: 12,
          count: 40,
          clientY: y,
          scrollTop,
          startScroll: 400,
        }
        const top = rowTop(o)
        assert.ok(
          top >= scrollTop && top + ROW <= scrollTop + VIEW,
          `scroll ${scrollTop} y ${y}: top ${top}`,
        )
      }
  },
)
t('one song: nowhere to go', () => {
  assert.deepEqual(drag({ from: 0, count: 1, clientY: 9000 }), {
    offset: 0,
    to: 0,
  })
  assert.deepEqual(drag({ from: 0, count: 1, clientY: -9000 }), {
    offset: 0,
    to: 0,
  })
})

// ---- auto-scroll ----
t('auto-scroll stops at the end of the songs, not past them', () => {
  const max = 40 * ROW - VIEW
  assert.equal(
    queueAutoScroll({
      scrollTop: max - 10,
      speed: 42,
      count: 40,
      row: ROW,
      viewportHeight: VIEW,
    }),
    max,
  )
  assert.equal(
    queueAutoScroll({
      scrollTop: max,
      speed: 42,
      count: 40,
      row: ROW,
      viewportHeight: VIEW,
    }),
    max,
  )
})
t('auto-scroll stops at the top', () => {
  assert.equal(
    queueAutoScroll({
      scrollTop: 10,
      speed: -42,
      count: 40,
      row: ROW,
      viewportHeight: VIEW,
    }),
    0,
  )
})
t('auto-scroll: a short queue does not scroll at all', () => {
  assert.equal(
    queueAutoScroll({
      scrollTop: 0,
      speed: 42,
      count: 6,
      row: ROW,
      viewportHeight: VIEW,
    }),
    0,
  )
})

// ---- edge auto-scroll is time-based (0.7.1, Bug 2) ----
// One second of dragging held at `depth` px into the bottom edge zone, at
// `hz`, with the app's own loop (fractional position kept between frames).
const EDGE = 48
const simulate = (hz, depth, seconds = 1, jitter = 0) => {
  const rect = { top: 100, bottom: 100 + VIEW }
  let pos = 0
  let t = 0
  let last = null
  const frames = Math.round(hz * seconds)
  for (let i = 0; i <= frames; i++) {
    const speed = queueAutoScrollSpeed({
      pointerY: rect.bottom - EDGE + depth,
      top: rect.top,
      bottom: rect.bottom,
      edge: EDGE,
    })
    const step = last === null ? 0 : queueAutoScrollStep(speed, t - last)
    pos = queueAutoScroll({
      scrollTop: pos,
      speed: step,
      count: 4000,
      row: ROW,
      viewportHeight: VIEW,
    })
    last = t
    t += 1000 / hz + (jitter ? (((i * 7919) % 7) - 3) * jitter : 0)
  }
  return pos
}
t('auto-scroll: the same distance in 1 s at 60 Hz and at 200 Hz', () => {
  for (const depth of [1, 10, 24, 48]) {
    const a = simulate(60, depth)
    const b = simulate(200, depth)
    assert.ok(
      Math.abs(a - b) <= 1,
      `depth ${depth}: ${a} px at 60 Hz, ${b} px at 200 Hz`,
    )
  }
})
t(
  'auto-scroll: at 60 Hz the speed is what 0.6.8 had (depth/4 rounded up, per frame)',
  () => {
    for (const depth of [1, 10, 24, 48])
      assert.ok(Math.abs(simulate(60, depth) - 60 * Math.ceil(depth / 4)) <= 1)
  },
)
t('auto-scroll: 144 Hz and uneven frames give the same distance too', () => {
  const a = simulate(60, 20)
  assert.ok(Math.abs(simulate(144, 20) - a) <= 1)
  assert.ok(Math.abs(simulate(200, 20, 1, 0.4) - a) <= 2)
})
t('auto-scroll: upward at the top edge, nothing in the middle', () => {
  assert.ok(
    queueAutoScrollSpeed({ pointerY: 105, top: 100, bottom: 700, edge: EDGE }) <
      0,
  )
  assert.equal(
    queueAutoScrollSpeed({ pointerY: 400, top: 100, bottom: 700, edge: EDGE }),
    0,
  )
})
t('auto-scroll: a long stall moves at most a 50 ms frame', () => {
  assert.equal(queueAutoScrollStep(600, 2000), 30)
  assert.equal(queueAutoScrollStep(600, -5), 0)
})

// 0.7.4 (RE-04): the playing song keeps its own position after a move.
const { moveItem, movedIndex } = await import(
  pathToFileURL(path.join(root, 'src/utils/songListFunctions.ts')).href
)
t('moved index matches moveItem for every from/to/i in a 7-song queue', () => {
  const list = [0, 1, 2, 3, 4, 5, 6]
  for (let from = 0; from < 7; from++)
    for (let to = 0; to < 7; to++) {
      const next = moveItem(list, from, to)
      for (let i = 0; i < 7; i++)
        assert.equal(next[movedIndex(i, from, to)], list[i], `${i} ${from}→${to}`)
    }
})
t('a duplicated song: the playing copy stays the playing one', () => {
  // Queue A B A C, playing the second A (index 2); move C to the top.
  const queue = ['A', 'B', 'A', 'C'].map((id, n) => ({ id, n }))
  const next = moveItem(queue, 3, 0)
  const i = movedIndex(2, 3, 0)
  assert.equal(next[i].n, 2)
  // 0.7.3 looked the id up and landed on the first A.
  assert.notEqual(next.findIndex((s) => s.id === 'A'), i)
})

console.log(`\n${passed} passed, ${failed} failed`)
