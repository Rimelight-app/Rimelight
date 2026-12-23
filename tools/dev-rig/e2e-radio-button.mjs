// "Start radio" button at the top of album and artist pages, in the built app
// (pnpm electron:build first), against a fake Subsonic server:
//   - the album page shows it after Add to queue, the artist page after Shuffle
//   - a click replaces the queue with similar songs, turns on "Keep playing
//     similar music" and plays
//   - offline it is disabled, and it works again once back online
// Usage: xvfb-run -a node tools/dev-rig/e2e-radio-button.mjs   (needs ffmpeg)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { launch, login, sleep } from './perf/lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-radio-'))
const tone = path.join(dir, 'tone.m4a')
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
  'sine=frequency=440:duration=30', '-c:a', 'aac', '-b:a', '128k', tone])

const song = (id, title, albumId = 'al-1') => ({
  id, title, isDir: false, type: 'music', artist: 'Mira Vale', artistId: 'ar-1',
  album: albumId === 'al-1' ? 'Neon Tides' : 'Other', albumId, duration: 30,
  suffix: 'm4a', contentType: 'audio/mp4', bitRate: 128, track: 1,
})
const albumSongs = [song('s-1', 'Opening'), song('s-2', 'Second')]
const similar = [song('x-1', 'Similar one', 'al-9'), song('x-2', 'Similar two', 'al-9'), song('x-3', 'Similar three', 'al-9')]
const album = {
  id: 'al-1', name: 'Neon Tides', artist: 'Mira Vale', artistId: 'ar-1',
  songCount: 2, duration: 60, created: '2026-01-01T00:00:00Z', song: albumSongs,
}
const artist = {
  id: 'ar-1', name: 'Mira Vale', albumCount: 1,
  album: [{ ...album, song: undefined }],
}

const calls = []
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://fake')
  const endpoint = url.pathname.split('/').pop().replace('.view', '')
  calls.push({ endpoint, id: url.searchParams.get('id') })
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }
  if (endpoint === 'stream') {
    const data = fs.readFileSync(tone)
    res.writeHead(200, { ...cors, 'content-type': 'audio/mp4', 'accept-ranges': 'bytes', 'content-length': data.length })
    return res.end(data)
  }
  if (endpoint === 'getCoverArt') {
    res.writeHead(404, cors)
    return res.end()
  }
  const extra = {
    getAlbum: { album },
    getArtist: { artist },
    getSimilarSongs: { similarSongs: { song: similar } },
    getSimilarSongs2: { similarSongs2: { song: similar } },
    getTopSongs: { topSongs: { song: albumSongs } },
    search3: { searchResult3: { song: albumSongs } },
  }[endpoint] ?? {}
  res.writeHead(200, { ...cors, 'content-type': 'application/json' })
  res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.64.2', openSubsonic: true, ...extra } }))
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
const SERVER = `http://127.0.0.1:${fake.address().port}`

let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const ok = (v, msg) => {
  if (!v) throw new Error(msg)
}
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await fn()
    if (last) return last
    await sleep(200)
  }
  return last
}

const s = await launch({ engine: 'html', fresh: true, login: false, userData: path.join(dir, 'userdata'), size: [1400, 900] })
const { win } = s
await login(win, SERVER)
await win.waitForFunction(() => !!window.__cp, null, { timeout: 30000 })
const go = (hash) => win.evaluate((h) => { window.location.hash = h }, hash)
const button = () => win.locator('[data-testid="header-start-radio"]')
/** The tooltip/label of the header buttons, in order, up to the radio button. */
const neighbours = () =>
  win.evaluate(() => {
    const b = document.querySelector('[data-testid="header-start-radio"]')
    const row = b?.closest('.mb-5')
    if (!row || !b) return null
    const buttons = [...row.querySelectorAll('button')]
    const i = buttons.indexOf(b)
    return { before: buttons[i - 1]?.querySelector('svg')?.getAttribute('class') ?? '', index: i }
  })
const player = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return {
      queue: p.songlist.currentList.map((x) => x.id),
      playing: p.playerState.isPlaying,
      autoDj: window.__cp.settings.getState().autoDj,
    }
  })
const reset = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    p.actions.setPlayingState(false)
    p.actions.setSongList([], 0)
    window.__cp.settings.getState().set({ autoDj: false })
  })

// ---------------------------------------------------------------- album
await go('/library/albums/al-1')
await t('album page: the button is there, enabled', async () => {
  ok(await until(async () => (await button().count()) === 1), 'no button')
  ok(await button().isEnabled(), 'disabled')
})
await t('album page: right after Add to queue', async () => {
  const n = await neighbours()
  ok(n && /list-plus/.test(n.before), JSON.stringify(n))
})
await win.screenshot({ path: path.join(os.tmpdir(), 'radio-album-header.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } })
await t('album page: a click starts radio from the album', async () => {
  await reset()
  calls.length = 0
  await button().click()
  const p = await until(async () => {
    const x = await player()
    return x.playing && x.queue.length === 3 ? x : null
  })
  ok(p, JSON.stringify(await player()))
  ok(JSON.stringify(p.queue) === JSON.stringify(['x-1', 'x-2', 'x-3']), p.queue.join())
  ok(p.autoDj, 'Keep playing similar music is off')
  ok(calls.some((c) => c.endpoint === 'getSimilarSongs' && c.id === 'al-1'), 'no getSimilarSongs for the album')
})
await t('offline: disabled, then enabled again once back online', async () => {
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  ok(await until(async () => !(await button().isEnabled())), 'still enabled offline')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  ok(await until(async () => button().isEnabled()), 'not enabled again')
})

// ---------------------------------------------------------------- artist
// The album page stays until the artist's is ready, and has this button too.
await button().evaluate((b) => { b.dataset.oldPage = '1' })
await go('/library/artists/ar-1')
await until(async () => (await win.locator('[data-old-page]').count()) === 0)
await t('artist page: the button is there, right after Shuffle', async () => {
  ok(await until(async () => (await button().count()) === 1), 'no button')
  const n = await neighbours()
  ok(n && /shuffle/.test(n.before), JSON.stringify(n))
})
await win.screenshot({ path: path.join(os.tmpdir(), 'radio-artist-header.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } })
await t('artist page: a click starts radio from the artist', async () => {
  await reset()
  calls.length = 0
  await button().click()
  const p = await until(async () => {
    const x = await player()
    return x.playing && x.queue.length === 3 ? x : null
  })
  ok(p, JSON.stringify(await player()))
  ok(p.autoDj, 'Keep playing similar music is off')
  ok(calls.some((c) => c.endpoint === 'getSimilarSongs2' && c.id === 'ar-1'), 'no getSimilarSongs2 for the artist')
})
await t('no page errors', () => ok(s.errors.length === 0, s.errors.join(' | ')))

await s.close()
fake.close()
fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
