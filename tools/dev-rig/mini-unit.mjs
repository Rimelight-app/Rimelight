// The mini player in numbers (0.8.1): where it opens, snaps and stays inside,
// what its page may ask for, and which songs it lists as next.
// Usage: node tools/dev-rig/mini-unit.mjs
import assert from 'node:assert/strict'
import { corner, FIRST, GAP, openAt, readCommand, readWindowEvent, settingsOf, sizeOf, snap } from '../../electron/main/core/mini/rules.ts'
import { comingUp } from '../../src/service/mini-rules.ts'

let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const screen = { x: 0, y: 32, width: 1920, height: 1048 }
const right = { x: 1920, y: 0, width: 1280, height: 800 }
const inside = (r, a) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height

t('the first time: 340x124, 12 px from the bottom right corner', () => {
  assert.deepEqual(openAt({}, [screen]), { x: 1920 - 340 - 12, y: 1080 - 124 - 12, width: 340, height: 124 })
  for (const nothing of [null, undefined, 'x', { x: 'a' }, { width: Number.NaN, height: 5 }]) assert.deepEqual(openAt(nothing, [screen]), corner(screen, FIRST))
})
t('it opens where it was, on every screen', () => {
  const saved = { x: 2000, y: 100, width: 300, height: 500 }
  assert.deepEqual(openAt(saved, [screen, right]), saved)
  assert.deepEqual(openAt({ ...saved, x: 40 }, [screen, right]), { ...saved, x: 40 })
})
t('partly outside: moved in; more than half outside or on a screen that is gone: the nearest corner', () => {
  assert.deepEqual(openAt({ x: 1700, y: 400, width: 340, height: 124 }, [screen]), { x: 1580, y: 400, width: 340, height: 124 })
  assert.deepEqual(openAt({ x: 3000, y: 100, width: 300, height: 500 }, [screen]), { x: 1920 - 300 - GAP, y: 32 + GAP, width: 300, height: 500 })
  assert.deepEqual(openAt({ x: -900, y: 5000, width: 300, height: 200 }, [screen, right]), { x: GAP, y: 1080 - 200 - GAP, width: 300, height: 200 })
})
t('5 000 random places: always whole on a screen, never larger than it', () => {
  let seed = 1
  const rnd = (a, b) => {
    seed = (seed * 48271) % 2147483647
    return Math.round(a + ((b - a) * seed) / 2147483647)
  }
  for (let i = 0; i < 5000; i++) {
    const r = openAt({ x: rnd(-5000, 6000), y: rnd(-3000, 4000), width: rnd(1, 2600), height: rnd(1, 1600) }, i % 2 ? [screen, right] : [right])
    assert.ok([screen, right].some((a) => inside(r, a)), JSON.stringify(r))
    assert.ok(Object.values(r).every(Number.isInteger))
  }
})
t('no size smaller than 200x64', () => {
  assert.deepEqual(sizeOf({ width: 10, height: 10 }), { width: 200, height: 64 })
  assert.deepEqual(sizeOf({ width: 300.4, height: 99.6 }), { width: 300, height: 100 })
  assert.equal(sizeOf({ width: '300', height: 100 }), null)
})
t('close to an edge or a corner: 12 px from it; else as it is', () => {
  const r = { width: 340, height: 124 }
  assert.deepEqual(snap({ ...r, x: 29, y: 500 }, screen), { ...r, x: 12, y: 500 })
  assert.deepEqual(snap({ ...r, x: 30, y: 500 }, screen), { ...r, x: 30, y: 500 })
  assert.deepEqual(snap({ ...r, x: -20, y: 32 + 25 }, screen), { ...r, x: 12, y: 44 })
  assert.deepEqual(snap({ ...r, x: 1560, y: 940 }, screen), { ...r, x: 1568, y: 944 })
  assert.deepEqual(snap({ ...r, x: 1935, y: 300 }, right), { ...r, x: 1932, y: 300 })
})
t('the page may ask for these things and nothing else', () => {
  for (const c of [{ do: 'playPause' }, { do: 'next' }, { do: 'previous' }, { do: 'like' }, { do: 'shuffle' }, { do: 'repeat' }, { do: 'back' }, { do: 'seek', seconds: 3.5 }, { do: 'volume', up: true }, { do: 'keepOnTop', on: false }, { do: 'play', index: 4, key: 'abc' }]) {
    assert.deepEqual(readCommand(c), c)
    // Whatever comes along with it stays behind.
    assert.deepEqual(readCommand({ ...c, url: 'http://x' }), c)
  }
  for (const c of [null, 1, 'next', {}, { do: 'quit' }, { do: 'seek' }, { do: 'seek', seconds: -1 }, { do: 'seek', seconds: Number.POSITIVE_INFINITY }, { do: 'seek', seconds: '3' }, { do: 'volume' }, { do: 'volume', up: 1 }, { do: 'keepOnTop', on: 'yes' }, { do: 'play', index: 1.5, key: 'a' }, { do: 'play', index: -1, key: 'a' }, { do: 'play', index: 1 }, { do: 'play', index: 1, key: 'x'.repeat(500) }, { do: '__proto__' }, { do: 'constructor' }]) assert.equal(readCommand(c), null)
  for (const e of [{ window: 'ready' }, { window: 'dragging' }, { window: 'drag', x: 1, y: 2 }, { window: 'dropped', x: -5, y: 2 }, { window: 'resize', width: 300, height: 90 }]) assert.deepEqual(readWindowEvent(e), e)
  for (const e of [null, {}, { window: 'close' }, { window: 'drag', x: 1 }, { window: 'drag', x: Number.NaN, y: 1 }, { window: 'dropped' }, { window: 'resize', width: 1e9, height: 1 }]) assert.equal(readWindowEvent(e), null)
})
t('a setting that is missing is on', () => {
  assert.ok(Object.values(settingsOf(null)).every((v) => v === true))
  assert.equal(settingsOf({ settings: { lyrics: false } }).lyrics, false)
  assert.equal(settingsOf({ settings: { lyrics: false } }).snap, true)
})
t('next songs: the following three, fewer at the end, round again with Repeat all but never the playing one', () => {
  const list = ['a', 'b', 'c', 'd', 'e']
  const next = (i, all, l = list) => comingUp(l, i, all).map((x) => `${x.index}${x.entry}`).join(' ')
  assert.equal(next(0, false), '1b 2c 3d')
  assert.equal(next(3, false), '4e')
  assert.equal(next(4, false), '')
  assert.equal(next(3, true), '4e 0a 1b')
  assert.equal(next(1, true, ['a', 'b']), '0a')
  assert.equal(next(0, true, ['a']), '')
  assert.equal(next(0, true, []), '')
  assert.equal(next(9, false), '')
})
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
