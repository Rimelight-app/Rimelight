// 0.7.4 (LY-03): which lyrics show as synced (src/app/components/fullscreen/
// lrc.ts isSyncedLrc). 0.7.3 checked only whether the text began with
// [00:, [01: or [02:.
// Usage: node tools/dev-rig/lyrics-sync-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { isSyncedLrc, parseLrc } = await import(
  pathToFileURL(path.join(root, 'src/app/components/fullscreen/lrc.ts')).href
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
    console.log(`FAIL  ${name}: ${e.message.split('\n')[0]}`)
    process.exitCode = 1
  }
}
const old = (v) => ['[00:', '[01:', '[02:'].some((p) => v.trim().startsWith(p))

t('plain synced LRC', () => assert.equal(isSyncedLrc('[00:01.00]One\n[00:03.50]Two'), true))
t('ID tags first (0.7.3: plain text)', () => {
  const v = '[ar:Нощна смяна]\n[ti:Title]\n[offset:+100]\n\n[00:12.00]First\n[00:15.00]Second'
  assert.equal(old(v), false)
  assert.equal(isSyncedLrc(v), true)
})
t('first line after 3 minutes (0.7.3: plain text)', () => {
  const v = '[03:10.00]Late start\n[03:14.20]Next'
  assert.equal(old(v), false)
  assert.equal(isSyncedLrc(v), true)
  assert.equal(parseLrc(v)[0].time, 190000)
})
t('multiple stamps on a line, CJK and RTL text', () =>
  assert.equal(isSyncedLrc('[00:01.00][00:20.00]繰り返し\n[00:05.00]שלום'), true))
t('plain text stays plain', () =>
  assert.equal(isSyncedLrc('Verse one\nLine two [1:2] with brackets\n\n[Chorus]\nLa la'), false))
t('section labels are not stamps', () => assert.equal(isSyncedLrc('[Intro]\n[Verse 1]\nWords'), false))
t('a stray stamp in mostly plain text stays plain', () =>
  assert.equal(isSyncedLrc('[00:01.00]One\nTwo\nThree\nFour'), false))
t('empty text is not synced', () => assert.equal(isSyncedLrc(''), false))
t('mm:ss without fraction', () => assert.equal(isSyncedLrc('[1:05]A\n[1:09]B'), true))

console.log(`\n${passed} passed, ${failed} failed`)
