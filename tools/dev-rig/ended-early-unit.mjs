// When mpv's "end of file" is no end (electron/main/core/mpv/ended-early.ts).
// Usage: node tools/dev-rig/ended-early-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import { endedEarly } from '../../electron/main/core/mpv/ended-early.ts'

let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n')[0]}`)
  }
}
const early = (at, duration = 200, length = 200) => endedEarly({ at, duration, length })

t('in the middle: the connection broke', () => assert.equal(early(70), true))
t('at the very start, too', () => assert.equal(early(0), true))
t('at the end: the song is over', () => assert.equal(early(200), false))
t('the last three seconds count as the end', () => assert.deepEqual([197.1, 196.9].map((s) => early(s)), [false, true]))
t('after the end (tags are shorter than the file)', () => assert.equal(early(205), false))
t('mpv guessed too long (an MP3 without a table): over at the real end', () => assert.equal(early(200, 900, 200), false))
t('the tags say too much: over at the real end', () => assert.equal(early(200, 200, 260), false))
t('a length is missing: nothing is known', () => {
  assert.equal(early(70, 0, 200), false)
  assert.equal(early(70, 200, 0), false)
  assert.equal(early(70, Number.NaN, 200), false)
  assert.equal(early(Number.NaN), false)
})
t('a song of two seconds is never broken', () => assert.equal(early(0, 2, 2), false))
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
