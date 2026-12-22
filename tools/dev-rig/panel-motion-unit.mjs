// The right-hand panel's state machine (0.7.5):
// src/app/components/glass/panel-motion-rules.ts. The real panel:
// e2e-panel-close-reversals.mjs, e2e-panel-focus.mjs.
// Usage: node tools/dev-rig/panel-motion-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { CLOSED, panelStep } = await import(
  pathToFileURL(path.join(root, 'src/app/components/glass/panel-motion-rules.ts')).href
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
const ask = (tab, still) => ({ type: 'request', tab, still })
const run = (events, s = CLOSED) => events.reduce((x, e) => panelStep(x, typeof e === 'function' ? e(x) : e), s)
const ready = (s) => ({ type: 'ready', generation: s.generation })
const done = (s) => ({ type: 'finished', generation: s.generation })
const OPEN = run([ask('queue'), ready, done])

t('a cold open prepares, slides, rests', () => {
  const a = run([ask('queue')])
  assert.deepEqual([a.phase, a.tab, a.shown, a.switched], ['preparing', 'queue', false, false])
  const b = panelStep(a, ready(a))
  assert.deepEqual([b.phase, b.shown], ['opening', true])
  assert.equal(OPEN.phase, 'open')
})
t('closing keeps the content until the slide is over', () => {
  const a = run([ask(null)], OPEN)
  assert.deepEqual([a.phase, a.tab, a.shown], ['closing', 'queue', false])
  const b = panelStep(a, done(a))
  assert.deepEqual([b.phase, b.tab], ['closed', null])
})
t('the same tab while closing turns round at once; the other one prepares', () => {
  const closing = run([ask(null)], OPEN)
  assert.equal(panelStep(closing, ask('queue')).phase, 'opening')
  const other = panelStep(closing, ask('lyrics'))
  assert.deepEqual([other.phase, other.tab, other.switched], ['preparing', 'lyrics', true])
})
t('a finished slide of an earlier direction clears nothing', () => {
  const closing = run([ask(null)], OPEN)
  const late = done(closing)
  const again = panelStep(closing, ask('queue'))
  assert.equal(panelStep(again, late), again)
  const lateReady = { type: 'ready', generation: 1 }
  assert.equal(panelStep(again, lateReady), again)
})
t('a tab change while open or opening keeps the slide', () => {
  const opening = run([ask('queue'), ready])
  const a = panelStep(opening, ask('lyrics'))
  assert.deepEqual([a.phase, a.tab, a.switched, a.generation], ['opening', 'lyrics', true, opening.generation])
})
t('closed while preparing: closes, and the late "ready" does nothing', () => {
  const a = run([ask('queue')])
  const b = panelStep(a, ask(null))
  assert.equal(b.phase, 'closing')
  assert.equal(panelStep(b, ready(a)), b)
})
t('reduced motion goes straight there from every phase', () => {
  const states = [CLOSED, run([ask('queue')]), run([ask('queue'), ready]), OPEN, run([ask(null)], OPEN)]
  for (const s of states) {
    assert.equal(panelStep(s, ask('lyrics', true)).phase, 'open')
    assert.equal(panelStep(s, ask(null, true)).phase, 'closed')
  }
})
t('the last request always wins (2 000 random sequences)', () => {
  let seed = 7
  const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k
  for (let i = 0; i < 2000; i++) {
    let s = CLOSED
    let want = null
    const late = []
    for (let j = 0; j < 12; j++) {
      const k = rnd(5)
      if (k < 3) {
        want = [null, 'queue', 'lyrics'][k]
        s = panelStep(s, ask(want, rnd(9) === 0))
      } else if (k === 3 && late.length) s = panelStep(s, late[rnd(late.length)])
      late.push(ready(s), done(s))
    }
    for (let j = 0; j < 3; j++) s = panelStep(panelStep(s, ready(s)), done(s))
    assert.equal(s.tab, want)
    assert.equal(s.phase, want ? 'open' : 'closed')
  }
})
console.log(`${n} passed`)
