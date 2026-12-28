// Numbers and times as they are written in the app (0.8.1).
//   - a time past a day keeps its days: 30 hours aren't "06:00:00";
//   - "3 min 20 s" has no leading zeros, and never an empty text;
//   - counts are grouped (50 543) in badges, tables and texts;
//   - a little isn't nothing: "< 1 min", "< 1%", and 99% isn't "100%".
// Usage: node tools/dev-rig/numbers-unit.mjs
import assert from 'node:assert/strict'
import { importApp } from './lib/bundle.mjs'

const { convertSecondsToTime: clock, convertSecondsToHumanRead: read } =
  await importApp("export * from '@/utils/convertSecondsToTime'")
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 5).join(' ')}`)
  }
}
const all = (fn, cases) => {
  for (const [from, to] of cases) assert.equal(fn(from), to, `${from}`)
}
const H = 3600
t('song times are as they were in 0.8.0', () =>
  all(clock, [[0, '00:00'], [6, '00:06'], [59.9, '00:59'], [60, '01:00'], [200, '03:20'], [3599, '59:59'], [H, '01:00:00'], [10 * H + 61, '10:01:01'], [24 * H - 1, '23:59:59']]))
t('a time past a day keeps its days', () =>
  all(clock, [[24 * H, '24:00:00'], [30 * H, '30:00:00'], [100 * H + 5, '100:00:05'], [40 * 24 * H, '960:00:00']]))
t('a length in words', () =>
  all(read, [[0, '0 s'], [45, '45 s'], [60, '1 min'], [100, '1 min 40 s'], [625, '10 min 25 s'], [H, '1 hr'], [H + 125, '1 hr 2 min'], [24 * H, '1 day'], [26 * H + 300, '1 day 2 hr 5 min'], [40 * 24 * H, '40 days']]))
t('no number from the server is no strange text', () => {
  assert.equal(clock(Number.NaN), '00:00')
  assert.equal(clock(undefined), '00:00')
  assert.equal(clock(-3), '00:00')
  assert.equal(read(undefined), '0 s')
})
const n = await importApp("export * from '@/utils/numbers'")
const texts = await importApp("export * from '@/i18n'")
t('counts are grouped, also in the texts', () => {
  assert.equal(n.fmtInt(50543), '50\u202f543')
  assert.equal(n.fmtInt(999), '999')
  assert.equal(texts.t('playlist.songCount', { count: 10000 }), '10\u202f000 songs')
  assert.equal(texts.t('playlist.songCount', { count: 1 }), '1 song')
})
t('a little is not nothing', () => {
  all(n.fmtHours, [[0, '0 min'], [20, '<\u202f1 min'], [60, '1 min'], [H * 1.75, '1.8 h'], [H * 1234, '1\u202f234 h']])
  assert.equal(n.fmtShare(0, 10), '0%')
  assert.equal(n.fmtShare(18, 50543), '<\u202f1%')
  assert.equal(n.fmtShare(1, 3), '33%')
  assert.equal(n.fmtShare(9999, 10000), '99%')
  assert.equal(n.fmtShare(10, 10), '100%')
  assert.equal(n.fmtShare(0, 0), '0%')
})
process.exit(failed ? 1 : 0)
