// One seek per gesture (0.7.5): src/app/hooks/use-seek-rules.ts. In the app:
// e2e-seek.mjs. Usage: node tools/dev-rig/seek-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { IDLE, seekKey, seekStep } = await import(
  pathToFileURL(path.join(root, 'src/app/hooks/use-seek-rules.ts')).href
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
/** Plays the events; returns the seeks and the previews along the way. */
const play = (events, duration = 200) => {
  let state = IDLE
  const seeks = []
  const previews = []
  for (const e of events) {
    const r = seekStep(state, e, duration)
    state = r.state
    previews.push(state.phase === 'active' ? state.value : null)
    if (r.commit !== undefined) seeks.push(r.commit)
  }
  return { seeks, previews, state }
}
const press = { type: 'press', token: 's' }
const move = (value) => ({ type: 'move', value })
const up = { type: 'release', token: 's' }

t('a drag previews and seeks once, on release', () => {
  const r = play([press, move(10), move(50), move(42), up, up])
  assert.deepEqual(r.seeks, [42])
  assert.deepEqual(r.previews, [null, 10, 50, 42, null, null])
})
t('a click is one seek', () => assert.deepEqual(play([press, move(77), up]).seeks, [77]))
t('a press that moved nothing is none', () => assert.deepEqual(play([press, up]).seeks, []))
t('cancelled: none, and the rest of the same press does nothing', () => {
  const r = play([press, move(10), { type: 'cancel' }, move(90), up])
  assert.deepEqual(r.seeks, [])
  assert.equal(r.previews[3], null)
  assert.deepEqual(play([press, move(1), { type: 'cancel' }, up, press, move(5), up]).seeks, [5])
})
t('another song by now: none', () => assert.deepEqual(play([press, move(10), { type: 'release', token: 'next' }]).seeks, []))
t('outside the bar: held to the song', () => {
  assert.deepEqual(play([press, move(-30), up]).seeks, [0])
  assert.deepEqual(play([press, move(9999), up]).seeks, [200])
  assert.deepEqual(play([press, move(Number.NaN), up]).seeks, [0])
})
t('keys gather into one seek', () => {
  const key = (value) => ({ type: 'key', token: 's', value })
  assert.deepEqual(play([key(5), key(10), key(15), up]).seeks, [15])
})
t('keys do nothing during a drag', () => {
  assert.deepEqual(play([press, move(10), { type: 'key', token: 's', value: 99 }, up]).seeks, [10])
})
t('what each key means', () => {
  const k = (key, shift = false) => seekKey(key, 100, 200, shift)
  assert.deepEqual([k('ArrowLeft'), k('ArrowRight'), k('ArrowRight', true), k('PageDown'), k('Home'), k('End')], [95, 105, 130, 70, 0, 199])
  assert.equal(k('a'), null)
  assert.equal(seekKey('ArrowRight', 198, 200, false), 199, 'never the very end: that would skip')
  assert.equal(seekKey('ArrowLeft', 2, 200, false), 0)
})
console.log(`${n} passed`)
