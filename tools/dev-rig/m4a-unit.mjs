// .m4a files with the built-in engine: which ones are ALAC (src/utils/m4a.ts),
// what the stream asks the server for (src/utils/song-stream-rules.ts), the
// retry safety net, and the ALAC label and lossless count in Stats.
// Usage: node tools/dev-rig/m4a-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const load = (p) => import(pathToFileURL(path.resolve(here, '../..', p)).href)
const m4a = await load('src/utils/m4a.ts')
const rules = await load('src/utils/song-stream-rules.ts')
const stats = await load('src/utils/libraryStats.ts')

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

const aac = { id: 'aac', suffix: 'm4a', bitRate: 256 }
const alac = { id: 'alac', suffix: 'm4a', bitRate: 900 }
const alacHiRes = { id: 'alac96', suffix: 'm4a', bitRate: 4200, bitDepth: 24, samplingRate: 96000 }
const flac = { id: 'flac', suffix: 'flac', bitRate: 1000 }
const mp3 = { id: 'mp3', suffix: 'mp3', bitRate: 320 }
const orig = { maxBitRate: '0', streamFormat: 'opus' }

// ---- isAlac ----
t('AAC .m4a at 256 kbps: not ALAC', () => assert.equal(m4a.isAlac(aac), false))
t('.m4a at 900 kbps: ALAC', () => assert.equal(m4a.isAlac(alac), true))
t('.m4a at exactly 500 kbps: not ALAC (above 500 only)', () =>
  assert.equal(m4a.isAlac({ suffix: 'm4a', bitRate: 500 }), false))
t('.m4a at 501 kbps: ALAC', () => assert.equal(m4a.isAlac({ suffix: 'm4a', bitRate: 501 }), true))
t('.m4a with no bitrate: not ALAC', () => assert.equal(m4a.isAlac({ suffix: 'm4a' }), false))
t('upper-case .M4A counts', () => assert.equal(m4a.isAlac({ suffix: 'M4A', bitRate: 900 }), true))
t('FLAC at 1000 kbps: not ALAC', () => assert.equal(m4a.isAlac(flac), false))
t('no suffix: not ALAC', () => assert.equal(m4a.isAlac({ bitRate: 900 }), false))

// ---- what the built-in engine asks for ----
t('AAC .m4a: the original (format m4a, no cap)', () =>
  assert.deepEqual(rules.builtinStream(aac, orig), { format: 'm4a', converted: null }))
t('ALAC: Opus, shown as converted', () =>
  assert.deepEqual(rules.builtinStream(alac, orig), { format: 'opus', converted: { format: 'opus' } }))
t('24-bit 96 kHz ALAC: Opus', () => assert.equal(rules.builtinStream(alacHiRes, orig).format, 'opus'))
t('FLAC and MP3: the original, as before', () => {
  assert.deepEqual(rules.builtinStream(flac, orig), { format: 'flac', converted: null })
  assert.deepEqual(rules.builtinStream(mp3, orig), { format: 'mp3', converted: null })
})
t('bitrate cap wins over ALAC: the cap format at the cap', () =>
  assert.deepEqual(rules.builtinStream(alac, { maxBitRate: '320', streamFormat: 'mp3' }), {
    maxBitRate: '320',
    format: 'mp3',
    converted: { format: 'mp3', kbps: 320 },
  }))
t('cap above the AAC bitrate: AAC stays the original', () =>
  assert.equal(rules.builtinStream(aac, { maxBitRate: '320', streamFormat: 'opus' }).format, 'm4a'))
t('cap below the AAC bitrate: converted to the cap, as before', () =>
  assert.equal(rules.builtinStream(aac, { maxBitRate: '128', streamFormat: 'opus' }).maxBitRate, '128'))

// ---- safety net: an .m4a judged as AAC that fails ----
const lowAlac = { id: 'low-alac', suffix: 'm4a', bitRate: 450 }
t('before a failure: asked for as the original', () =>
  assert.equal(rules.builtinStream(lowAlac, orig).format, 'm4a'))
const v0 = m4a.m4aVersion()
let heard = 0
const off = m4a.subscribeM4a(() => heard++)
t('first failure: marked, and listeners hear it', () => {
  assert.equal(m4a.convertM4aOnRetry(lowAlac), true)
  assert.equal(m4a.m4aVersion(), v0 + 1)
  assert.equal(heard, 1)
})
t('after the failure: asked for as Opus', () =>
  assert.deepEqual(rules.builtinStream(lowAlac, orig), { format: 'opus', converted: { format: 'opus' } }))
t('a second failure changes nothing (no new URL)', () => {
  assert.equal(m4a.convertM4aOnRetry(lowAlac), false)
  assert.equal(m4a.m4aVersion(), v0 + 1)
})
t('other .m4a songs are not affected', () => assert.equal(rules.builtinStream(aac, orig).format, 'm4a'))
t('only .m4a files: a failing MP3 or FLAC is not marked', () => {
  assert.equal(m4a.convertM4aOnRetry(mp3), false)
  assert.equal(m4a.convertM4aOnRetry(flac), false)
  assert.equal(rules.builtinStream(mp3, orig).format, 'mp3')
})
t('ALAC already converted: not marked again', () => assert.equal(m4a.convertM4aOnRetry(alac), false))
t('a song without id is not marked', () => assert.equal(m4a.convertM4aOnRetry({ suffix: 'm4a' }), false))
off()
t('unsubscribed listeners hear nothing', () => {
  m4a.convertM4aOnRetry({ id: 'another', suffix: 'm4a', bitRate: 200 })
  assert.equal(heard, 1)
})

// ---- labels ----
t('ALAC shows as ALAC and counts as lossless', () => {
  assert.equal(m4a.formatLabel(alac), 'ALAC')
  assert.equal(m4a.isLossless(alac), true)
})
t('AAC .m4a shows as M4A, lossy', () => {
  assert.equal(m4a.formatLabel(aac), 'M4A')
  assert.equal(m4a.isLossless(aac), false)
})
t('the other lossless endings stay lossless', () => {
  for (const suffix of ['flac', 'alac', 'wav', 'aiff', 'aif', 'ape', 'wv', 'dsf', 'dff'])
    assert.equal(m4a.isLossless({ suffix }), true, suffix)
  assert.equal(m4a.isLossless(mp3), false)
  assert.equal(m4a.isLossless({ suffix: 'ogg' }), false)
})

// ---- Stats ----
const song = (s, i) => ({
  id: `s${i}`,
  title: `t${i}`,
  artist: 'a',
  artistId: 'a',
  album: 'b',
  albumId: 'b',
  duration: 100,
  playCount: 1,
  ...s,
})
const lib = [aac, alac, flac, mp3].map((s, i) => song({ suffix: s.suffix, bitRate: s.bitRate }, i))
const st = stats.computeStats(lib)
t('Stats: ALAC counts as lossless (2 of 4)', () => assert.equal(st.losslessShare, 0.5))
t('Stats: ALAC listed as ALAC, AAC as M4A', () => {
  const labels = st.formats.map((f) => f.label).sort()
  assert.deepEqual(labels, ['ALAC', 'FLAC', 'M4A', 'MP3'])
})
t('Stats keeps the bitrate, so the kept fields give the same answer', () =>
  assert.deepEqual(stats.computeStats(lib.map(stats.statsFields)).losslessShare, 0.5))

console.log(`\n${passed} passed, ${failed} failed`)
