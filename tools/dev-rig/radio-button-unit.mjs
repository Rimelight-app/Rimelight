// "Start radio" button at the top of album and artist pages: the seed it
// shares with the "…" menu, the request that seed makes, and when the button
// is usable (src/service/radio-rules.ts).
// Usage: node tools/dev-rig/radio-button-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const r = await import(pathToFileURL(path.resolve(here, '../../src/service/radio-rules.ts')).href)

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

const album = { id: 'al-1', name: 'Neon Tides', artist: 'Mira Vale', song: [{ id: 's1' }] }
const artist = { id: 'ar-1', name: 'Mira Vale', albumCount: 2 }

t('album seed: kind album, the album id and name only', () =>
  assert.deepEqual(r.albumRadioSeed(album), { kind: 'album', id: 'al-1', name: 'Neon Tides' }))
t('artist seed: kind artist, the artist id and name only', () =>
  assert.deepEqual(r.artistRadioSeed(artist), { kind: 'artist', id: 'ar-1', name: 'Mira Vale' }))
t('album seed asks getSimilarSongs for the album', () =>
  assert.deepEqual(r.radioRequest(r.albumRadioSeed(album)), {
    path: '/getSimilarSongs',
    query: { id: 'al-1', count: String(r.RADIO_COUNT) },
    key: 'similarSongs',
  }))
t('artist seed asks getSimilarSongs2 for the artist', () =>
  assert.deepEqual(r.radioRequest(r.artistRadioSeed(artist)), {
    path: '/getSimilarSongs2',
    query: { id: 'ar-1', count: String(r.RADIO_COUNT) },
    key: 'similarSongs2',
  }))
t('Music on this computer: no request, so no button (album and artist)', () => {
  assert.equal(r.radioRequest(r.albumRadioSeed(album), true), null)
  assert.equal(r.radioRequest(r.artistRadioSeed(artist), true), null)
})
t('no id: no button', () => assert.equal(r.radioRequest(r.albumRadioSeed({ id: '', name: 'x' })), null))
t('usable: online and the server answers', () => assert.equal(r.radioOnlineNow(true, null), true))
t('disabled: the server is unreachable', () =>
  assert.equal(r.radioOnlineNow(true, { since: 1, reason: 'playback' }), false))
t('disabled: the computer is offline', () => assert.equal(r.radioOnlineNow(false, null), false))
t('usable again once the server answers', () => {
  const states = [null, { since: 1, reason: 'playback' }, null]
  assert.deepEqual(states.map((u) => r.radioOnlineNow(true, u)), [true, false, true])
})

console.log(`\n${passed} passed, ${failed} failed`)
