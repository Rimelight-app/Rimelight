// Lyrics cache (0.6.8): src/service/lyrics.ts against a fake Navidrome 0.64.2
// whose lyrics can change between plays. Checks that an empty answer is never
// cached, a cached empty entry (0.6.7) is ignored, the key is v3, a cached
// copy is shown at once and replaced in the background when the server's
// lyrics changed, and a failed or empty server answer never clears or
// replaces cached lyrics.
// Usage: node tools/dev-rig/lyrics-cache-unit.mjs   (Node 22.18+; jsdom, esbuild via Vite)
import assert from 'node:assert/strict'
import http from 'node:http'
import 'fake-indexeddb/auto'
import { JSDOM } from 'jsdom'
import { importApp } from './lib/bundle.mjs'

// ---------------------------------------------------------------- fake server
// song: what the server has for the one test song. Navidrome 0.64.2 answers
// getLyricsBySongId with "lyricsList":{} and getLyrics with
// "lyrics":{"value":""} when there are none.
const song = { synced: null, plain: null }
const calls = []
let mode = 'ok' // 'ok' | 'down' (connection reset) | 'http500' | 'failed'
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://fake')
  const endpoint = url.pathname.split('/').pop().replace('.view', '')
  calls.push(endpoint)
  if (mode === 'down') return req.socket.destroy()
  if (mode === 'http500') {
    res.writeHead(500)
    return res.end('oops')
  }
  const base = { version: '1.16.1', type: 'navidrome', serverVersion: '0.64.2', openSubsonic: true }
  let extra = {}
  if (mode === 'failed') extra = { status: 'failed', error: { code: 0, message: 'boom' } }
  else if (endpoint === 'getLyricsBySongId') {
    const list = []
    if (song.synced)
      list.push({
        displayArtist: 'Rig Artist',
        displayTitle: 'Song',
        lang: 'eng',
        synced: true,
        line: song.synced.map((value, i) => ({ start: song.starts?.[i] ?? i * 1000, value })),
      })
    if (song.plain)
      list.push({ displayArtist: 'Rig Artist', displayTitle: 'Song', lang: 'eng', synced: false, line: song.plain.map((value) => ({ value })) })
    extra = { status: 'ok', lyricsList: list.length ? { structuredLyrics: list } : {} }
  } else if (endpoint === 'getLyrics') {
    const text = (song.plain ?? song.synced ?? []).join('\n')
    extra = { status: 'ok', lyrics: text ? { artist: 'Rig Artist', title: 'Song', value: text } : { value: '' } }
  } else extra = { status: 'ok' }
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
  res.end(JSON.stringify({ 'subsonic-response': { ...base, ...extra } }))
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
const URL_ = `http://127.0.0.1:${fake.address().port}`

// ---------------------------------------------------------------- app
const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' })
for (const k of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage'])
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true })
dom.window.fetch = (...a) => fetch(...a)
// LRCLIB off: the internet is not part of these checks.
dom.window.DISABLE_LRCLIB = true
globalThis.DISABLE_LRCLIB = true
// The app logs failed requests; keep the output readable.
console.error = () => {}

const app = await importApp(`
export { lyrics } from '@/service/lyrics'
export { parseLrc } from '@/app/components/fullscreen/lrc'
export { usePlayerSettingsStore } from '@/store/player-settings.store'
export { useAppStore } from '@/store/app.store'
export { get, set, del, keys, clear } from 'idb-keyval'
`)
const { lyrics, parseLrc, usePlayerSettingsStore, useAppStore, get, set, keys, clear } = app

useAppStore.setState((s) => {
  s.data.url = URL_
  s.data.username = 'admin'
  s.data.password = 'test1234'
  s.data.authType = 0 // AuthType.PASSWORD
  s.data.extensionsSupported = { songLyrics: [1] }
  s.pages.lyricsCacheEnabled = true
})
const setPreferSynced = (on) =>
  usePlayerSettingsStore.setState((s) => {
    s.lyrics.preferSyncedLyrics = on
  })

const SONG = { id: 'song-1', artist: 'Rig Artist', title: 'Song', duration: 200 }
const key = (prefer, internal = true) => lyrics.getLyricsCacheKey(SONG, prefer, internal)

// One "play": what the lyrics view gets at once, and what it gets from the
// background check (null if nothing changed).
async function play() {
  let updated = null
  const shown = await lyrics.getLyrics(SONG, { onUpdate: (l) => (updated = l) })
  await lyrics.revalidated()
  return { shown, updated }
}
const text = (l) => l?.value ?? ''
const LRC = (lines) => lines.map((v, i) => `[${new Date(i * 1000).toISOString().slice(14, -2)}] ${v}`).join('\n')

let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message).split('\n').slice(0, 6).join(' ')}`)
    process.exitCode = 1
  }
}
const reset = async (prefer = true) => {
  await clear()
  song.synced = null
  song.plain = null
  mode = 'ok'
  calls.length = 0
  setPreferSynced(prefer)
}

// ---------------------------------------------------------------- checks
await t('the cache key is v3, same format otherwise', async () => {
  assert.equal(key(true), 'lyrics:v3:Rig Artist:Song:synced:internal')
  assert.equal(key(false, false), 'lyrics:v3:Rig Artist:Song:plain:external')
})

for (const prefer of [true, false]) {
  const label = prefer ? 'synced preferred' : 'plain preferred'

  await t(`${label}: no lyrics on the server → "No lyrics", nothing cached`, async () => {
    await reset(prefer)
    const { shown } = await play()
    assert.equal(text(shown), '')
    assert.deepEqual(await keys(), [])
  })

  await t(`${label}: lyrics added on the server later → shown on the next play, no cache clearing`, async () => {
    await reset(prefer)
    await play()
    song.synced = ['First line', 'Second line']
    const { shown } = await play()
    assert.equal(text(shown), prefer ? LRC(['First line', 'Second line']) : 'First line\nSecond line')
    assert.equal(text(await get(key(prefer))), text(shown))
  })

  await t(`${label}: lyrics fixed on the server → the cached copy shows first, then the new text replaces it`, async () => {
    await reset(prefer)
    song.synced = ['Old words', 'Old line two']
    await play()
    song.synced = ['New words', 'New line two']
    const { shown, updated } = await play()
    assert.match(text(shown), /Old words/)
    assert.match(text(updated), /New words/)
    assert.match(text(await get(key(prefer))), /New words/)
    // and the play after that shows the new text straight away
    const next = await play()
    assert.match(text(next.shown), /New words/)
    assert.equal(next.updated, null)
  })

  for (const m of ['down', 'http500', 'failed']) {
    await t(`${label}: server ${m} → cached lyrics still shown, cache untouched`, async () => {
      await reset(prefer)
      song.synced = ['Kept line']
      await play()
      const before = await get(key(prefer))
      mode = m
      const { shown, updated } = await play()
      assert.match(text(shown), /Kept line/)
      assert.equal(updated, null)
      assert.deepEqual(await get(key(prefer)), before)
    })
  }

  await t(`${label}: lyrics removed on the server → cached copy kept (an empty answer never clears)`, async () => {
    await reset(prefer)
    song.synced = ['Kept line']
    await play()
    song.synced = null
    const { shown, updated } = await play()
    assert.match(text(shown), /Kept line/)
    assert.equal(updated, null)
    assert.match(text(await get(key(prefer))), /Kept line/)
  })

  await t(`${label}: a cached empty entry (0.6.7) is ignored`, async () => {
    await reset(prefer)
    // What 0.6.7 wrote: under the v2 key, and (to be sure) under v3 too.
    const v2 = key(prefer).replace(':v3:', ':v2:')
    await set(v2, { value: '' })
    await set(key(prefer), { value: '' })
    await set(key(prefer).replace(':v3:', ':v3x:'), { value: '   ' })
    song.synced = ['Now it has lyrics']
    const { shown } = await play()
    assert.match(text(shown), /Now it has lyrics/)
    assert.match(text(await get(key(prefer))), /Now it has lyrics/)
  })

  await t(`${label}: the cached copy is returned before the server answers`, async () => {
    await reset(prefer)
    song.synced = ['Cached line']
    await play()
    calls.length = 0
    mode = 'down'
    const t0 = Date.now()
    const shown = await lyrics.getLyrics(SONG)
    const took = Date.now() - t0
    assert.match(text(shown), /Cached line/)
    assert.ok(took < 200, `took ${took} ms`)
    await lyrics.revalidated()
  })
}

await t('synced preferred: server plain lyrics later get synced lyrics → the synced ones replace them', async () => {
  await reset(true)
  song.plain = ['Plain one', 'Plain two']
  const first = await play()
  assert.equal(text(first.shown), 'Plain one\nPlain two')
  assert.equal((await get(key(true))).source, 'server-plain')
  song.synced = ['Synced one']
  const { updated } = await play()
  assert.equal(text(updated), LRC(['Synced one']))
  assert.equal((await get(key(true))).source, 'server-synced')
})

await t('synced preferred: cached synced lyrics are not replaced by the plain ones', async () => {
  await reset(true)
  song.synced = ['Synced one']
  await play()
  song.synced = null
  song.plain = ['Plain one']
  const { updated } = await play()
  assert.equal(updated, null)
  assert.equal(text(await get(key(true))), LRC(['Synced one']))
})

await t('the background check never asks LRCLIB, and asks the server once per play', async () => {
  await reset(true)
  song.synced = ['Line']
  await play()
  calls.length = 0
  await play()
  assert.deepEqual(calls, ['getLyricsBySongId'])
})

await t('lyrics cache turned off: nothing written, the server is asked every time', async () => {
  await reset(true)
  useAppStore.setState((s) => {
    s.pages.lyricsCacheEnabled = false
  })
  song.synced = ['A']
  await play()
  song.synced = ['B']
  const { shown } = await play()
  assert.equal(text(shown), LRC(['B']))
  assert.deepEqual(await keys(), [])
  useAppStore.setState((s) => {
    s.pages.lyricsCacheEnabled = true
  })
})

// 0.8.0: the minutes used to start again at an hour, and the lines of a long
// recording jumped to its beginning.
await t('lines after an hour keep their time and their order', async () => {
  await reset(true)
  song.synced = ['first', 'just before', 'after an hour', 'after two']
  song.starts = [0, 3_599_990, 3_665_200, 7_325_040]
  const { shown } = await play()
  song.starts = undefined
  assert.equal(text(shown), '[00:00.00] first\n[59:59.99] just before\n[61:05.20] after an hour\n[122:05.04] after two')
  assert.deepEqual(parseLrc(text(shown)).map((l) => l.time), [0, 3_599_990, 3_665_200, 7_325_040])
})

fake.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(process.exitCode ?? 0)
