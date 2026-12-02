// Gapless playback: which song is prepared next (src/service/gapless-rules.ts)
// and the two forms of mpv's loadfile command (electron/main/core/mpv/loadfile.ts).
// Usage: node tools/dev-rig/gapless-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const load = (p) => import(pathToFileURL(path.resolve(here, '../..', p)).href)
const r = await load('src/service/gapless-rules.ts')
const lf = await load('electron/main/core/mpv/loadfile.ts')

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

const songs = ['a', 'b', 'c'].map((id) => ({ id }))
const st = (o = {}) => ({
  enabled: true,
  mediaType: 'song',
  list: songs,
  index: 0,
  repeat: 'off',
  sleepAfterSong: false,
  ...o,
})
const next = (o) => r.nextGaplessSong(st(o))?.id ?? null

// ---- nextGaplessSong ----
t('first song: the second', () => assert.equal(next({}), 'b'))
t('middle song: the one after', () => assert.equal(next({ index: 1 }), 'c'))
t('last song, repeat off: none (the queue ends)', () => assert.equal(next({ index: 2 }), null))
t('last song, repeat all: the first', () => assert.equal(next({ index: 2, repeat: 'all' }), 'a'))
t('repeat all, not the last: the next one', () => assert.equal(next({ index: 0, repeat: 'all' }), 'b'))
t('repeat one: none (the song loops itself)', () => assert.equal(next({ repeat: 'one' }), null))
t('repeat one at the last song: none', () => assert.equal(next({ index: 2, repeat: 'one' }), null))
t('setting off: none', () => assert.equal(next({ enabled: false }), null))
t('radio: none', () => assert.equal(next({ mediaType: 'radio' }), null))
t('podcast: none', () => assert.equal(next({ mediaType: 'podcast' }), null))
t('sleep timer "end of song": none', () => assert.equal(next({ sleepAfterSong: true }), null))
t('sleep timer with repeat all at the end: none', () =>
  assert.equal(next({ index: 2, repeat: 'all', sleepAfterSong: true }), null))
t('empty queue: none', () => assert.equal(next({ list: [], index: 0 }), null))
t('index past the end: none', () => assert.equal(next({ index: 5 }), null))
t('negative index: none', () => assert.equal(next({ index: -1 }), null))
t('fractional index: none', () => assert.equal(next({ index: 0.5 }), null))
t('one song, repeat all: itself again', () => assert.equal(next({ list: [songs[0]], repeat: 'all' }), 'a'))
t('one song, repeat off: none', () => assert.equal(next({ list: [songs[0]] }), null))
t('same song twice in a row: the second copy', () => {
  const list = [{ id: 'a' }, { id: 'a' }, { id: 'b' }]
  assert.equal(r.nextGaplessSong(st({ list })), list[1])
})
t('reads the queue as it is (Play next inserted after the current)', () =>
  assert.equal(next({ list: [songs[0], { id: 'x' }, ...songs.slice(1)] }), 'x'))
t('returns the song object itself (not a copy)', () => assert.equal(r.nextGaplessSong(st()), songs[1]))
t('repeatOf: 0 off, 1 all, 2 one, anything else off', () => {
  assert.equal(r.repeatOf(0), 'off')
  assert.equal(r.repeatOf(1), 'all')
  assert.equal(r.repeatOf(2), 'one')
  assert.equal(r.repeatOf(7), 'off')
})
t('sameNext: equal fields are the same; any field differs is not', () => {
  const a = { songId: 's', url: 'u', samplerate: 0, afterUrl: 'p' }
  assert.equal(r.sameNext(a, { ...a }), true)
  assert.equal(r.sameNext(null, null), true)
  assert.equal(r.sameNext(a, null), false)
  for (const k of Object.keys(a))
    assert.equal(r.sameNext(a, { ...a, [k]: k === 'samplerate' ? 96000 : 'x' }), false, k)
})

// ---- loadfile forms ----
t('mpv 0.35 / 0.37: no index argument', () => {
  assert.equal(lf.loadfileTakesIndex('0.35.1'), false)
  assert.equal(lf.loadfileTakesIndex('0.37.0'), false)
})
t('mpv 0.38 and later: index argument', () => {
  for (const v of ['0.38.0', '0.40.0', 'v0.41.0', '0.41.0-dirty', '1.0.0'])
    assert.equal(lf.loadfileTakesIndex(v), true, v)
})
t('the mpv-version property form ("mpv v0.41.0") is read too', () => {
  assert.equal(lf.loadfileTakesIndex('mpv v0.41.0'), true)
  assert.equal(lf.loadfileTakesIndex('mpv 0.37.0'), false)
})
t('git builds and unknown strings: not recognised (null)', () => {
  assert.equal(lf.loadfileTakesIndex('UNKNOWN'), null)
  assert.equal(lf.loadfileTakesIndex(''), null)
  assert.equal(lf.loadfileTakesIndex(null), null)
})
t('command, mpv >= 0.38: url, flags, -1, options', () =>
  assert.deepEqual(lf.loadfileCommand('http://h/s', 'append', { 'audio-samplerate': 96000 }, true), [
    'loadfile',
    'http://h/s',
    'append',
    -1,
    'audio-samplerate=96000',
  ]))
t('command, mpv < 0.38: url, flags, options', () =>
  assert.deepEqual(lf.loadfileCommand('http://h/s', 'replace', { 'audio-samplerate': 0 }, false), [
    'loadfile',
    'http://h/s',
    'replace',
    'audio-samplerate=0',
  ]))
t('option values are whole numbers (no text that could add options)', () =>
  assert.deepEqual(lf.loadfileCommand('u', 'append', { 'audio-samplerate': 44100.7 }, false).at(-1), 'audio-samplerate=44100'))

console.log(`--\n${passed} passed, ${failed} failed`)
