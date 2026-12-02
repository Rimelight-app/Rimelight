// Keep the computer awake while music plays: the rule and the on/off switch
// (src/service/keep-awake-rules.ts).
// Usage: node tools/dev-rig/keep-awake-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const r = await import(pathToFileURL(path.resolve(here, '../../src/service/keep-awake-rules.ts')).href)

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

const want = (o) => r.shouldKeepAwake({ enabled: true, playing: true, hasMedia: true, ...o })
t('playing a song, radio or podcast: awake', () => assert.equal(want({}), true))
t('paused (also "Can\'t reach", which pauses): not', () => assert.equal(want({ playing: false }), false))
t('stopped at the end of the queue (not playing): not', () => assert.equal(want({ playing: false, hasMedia: true }), false))
t('nothing selected: not', () => assert.equal(want({ hasMedia: false }), false))
t('setting off: never', () => assert.equal(want({ enabled: false }), false))

// A fake clock for the switch.
function rig() {
  let now = 0
  let seq = 0
  const timers = new Map()
  const sent = []
  const sw = r.createKeepAwakeSwitch((on) => sent.push([now, on]), {
    set: (fn, ms) => {
      const id = ++seq
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clear: (id) => timers.delete(id),
  })
  const advance = (ms) => {
    const end = now + ms
    for (;;) {
      const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      now = due[1].at
      timers.delete(due[0])
      due[1].fn()
    }
    now = end
  }
  return { sw, sent, advance }
}

t('on is sent at once', () => {
  const { sw, sent } = rig()
  sw.update(true)
  assert.deepEqual(sent, [[0, true]])
})
t('off is sent after 2 s', () => {
  const { sw, sent, advance } = rig()
  sw.update(true)
  advance(1000)
  sw.update(false)
  advance(1999)
  assert.deepEqual(sent, [[0, true]])
  advance(1)
  assert.deepEqual(sent, [[0, true], [3000, false]])
})
t('a song change (off then on within 2 s) sends nothing', () => {
  const { sw, sent, advance } = rig()
  sw.update(true)
  sw.update(false)
  advance(500)
  sw.update(true)
  advance(5000)
  assert.deepEqual(sent, [[0, true]])
})
t('repeated updates send only changes', () => {
  const { sw, sent, advance } = rig()
  for (let i = 0; i < 5; i++) sw.update(true)
  for (let i = 0; i < 5; i++) {
    sw.update(false)
    advance(300)
  }
  advance(3000)
  assert.deepEqual(sent, [[0, true], [2000, false]])
})
t('starts off: an off at the start sends nothing', () => {
  const { sw, sent, advance } = rig()
  sw.update(false)
  advance(5000)
  assert.deepEqual(sent, [])
})
t('dispose releases at once (setting turned off)', () => {
  const { sw, sent, advance } = rig()
  sw.update(true)
  advance(100)
  sw.dispose()
  assert.deepEqual(sent, [[0, true], [100, false]])
  advance(5000)
  assert.equal(sent.length, 2)
})
t('dispose while an off is pending: sent once', () => {
  const { sw, sent, advance } = rig()
  sw.update(true)
  sw.update(false)
  sw.dispose()
  advance(5000)
  assert.deepEqual(sent, [[0, true], [0, false]])
})
t('dispose when off: nothing', () => {
  const { sw, sent } = rig()
  sw.dispose()
  assert.deepEqual(sent, [])
})

console.log(`--\n${passed} passed, ${failed} failed`)
