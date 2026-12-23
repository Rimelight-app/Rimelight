// ALAC under "Music on this computer", in the built app (pnpm electron:build
// first) with the real mpv: the local server converts ALAC to FLAC once and
// serves it from <userData>/local-cache.
//   - 16-bit 44.1 kHz and 24-bit 96 kHz ALAC play with the built-in engine,
//     seeking works, a second play comes from the cache
//   - two ALAC songs in a row with gapless on
//   - after a restart the cache is still used
//   - RIMELIGHT_MPV=/nonexistent: "Playing ALAC needs mpv"
//   - an mpv that fails to convert: a clear message, the next song plays
//   - the mpv engine plays ALAC as it is (no conversion)
// Usage: dbus-run-session -- xvfb-run -a node tools/dev-rig/e2e-local-alac.mjs
//        (needs ffmpeg and mpv)
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, sleep } from './perf/lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-local-alac-'))
const music = path.join(dir, 'music', 'ALAC Album')
const userData = path.join(dir, 'userdata')
const cache = path.join(userData, 'local-cache')
fs.mkdirSync(music, { recursive: true })

const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a])
const cover = path.join(dir, 'cover.png')
ff('-f', 'lavfi', '-i', 'color=c=teal:s=200x200:d=1', '-frames:v', '1', cover)
// Audio first, then the cover as embedded art (a video track to mpv).
const make = (file, title, track, rate, codec, fmt, seconds = 30) => {
  const bare = path.join(dir, `bare-${file}`)
  ff('-f', 'lavfi', '-i', `sine=frequency=330:duration=${seconds}:sample_rate=${rate}`,
    '-f', 'lavfi', '-i', `anoisesrc=color=white:duration=${seconds}:sample_rate=${rate}:amplitude=0.4`,
    '-filter_complex', 'amix=inputs=2,aformat=channel_layouts=stereo', '-c:a', codec, ...fmt, bare)
  ff('-i', bare, '-i', cover, '-map', '0:a', '-map', '1', '-c:a', 'copy', '-c:v', 'png',
    '-disposition:v', 'attached_pic', '-metadata', `title=${title}`, '-metadata', 'album=ALAC Album',
    '-metadata', 'artist=Rig', '-metadata', `track=${track}`, path.join(music, file))
  fs.rmSync(bare)
}
make('01 alac16.m4a', 'ALAC 16-bit', 1, 44100, 'alac', ['-sample_fmt', 's16p'])
make('02 alac24.m4a', 'ALAC 24-bit 96k', 2, 96000, 'alac', ['-sample_fmt', 's32p', '-bits_per_raw_sample', '24'])
// Not played before the gapless step: a song that was, the browser may still
// hold, and then it doesn't ask the server (and nothing is converted).
make('04 alac16 b.m4a', 'ALAC 16-bit B', 4, 44100, 'alac', ['-sample_fmt', 's16p'])
make('05 alac24 b.m4a', 'ALAC 24-bit 96k B', 5, 96000, 'alac', ['-sample_fmt', 's32p', '-bits_per_raw_sample', '24'])
make('03 aac.m4a', 'AAC', 3, 44100, 'aac', ['-b:a', '256k'])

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

let s
let win
async function start(opts = {}) {
  s = await launch({ engine: 'html', fresh: false, login: false, userData, size: [1280, 800], ...opts })
  win = s.win
  await win.waitForFunction(() => !!window.__cp && !!window.api?.localLibrary, null, { timeout: 30000 })
}
const until = async (fn, ms = 20000) => {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await fn()
    if (last) return last
    await sleep(200)
  }
  return last
}
async function api(endpoint, params = {}) {
  const c = await win.evaluate(() => window.api.localLibrary.connect())
  const salt = crypto.randomBytes(6).toString('hex')
  const tok = crypto.createHash('md5').update(c.password + salt).digest('hex')
  const q = new URLSearchParams({ u: c.username, t: tok, s: salt, v: '1.16.1', c: 'e2e', f: 'json', ...params })
  return fetch(`${c.url}/rest/${endpoint}?${q}`)
}
const json = async (endpoint, params) => (await (await api(endpoint, params)).json())['subsonic-response']
const audio = () =>
  win.evaluate(() => {
    const el = document.querySelector('audio[data-testid="player-song-audio"]')
    const st = window.__cp.player.getState()
    return {
      time: el?.currentTime ?? 0,
      duration: el?.duration ?? 0,
      paused: el?.paused ?? true,
      error: el?.error?.code ?? null,
      current: st.songlist.currentSong?.title ?? null,
      playbackError: st.playerState.playbackError?.title ?? null,
      quality: document.querySelector('[data-testid="track-quality"]')?.textContent ?? '',
    }
  })
async function playList(songs, index = 0) {
  await win.evaluate(
    ({ songs, index }) => {
      const p = window.__cp.player.getState()
      p.actions.setSongList(songs, index)
      p.actions.setPlayingState(true)
    },
    { songs, index },
  )
}
const playing = (title, after = 1) =>
  until(async () => {
    const a = await audio()
    return a.current === title && a.time > after && !a.paused && a.error === null ? a : null
  })
const cacheFiles = () => (fs.existsSync(cache) ? fs.readdirSync(cache).filter((n) => n.endsWith('.flac')).sort() : [])
const inode = (n) => fs.statSync(path.join(cache, n)).ino

// ---------------------------------------------------------------- first run
await start({ fresh: true })
await win.evaluate((p) => window.api.localLibrary.addPath(p), path.dirname(music))
await until(async () => {
  const x = await win.evaluate(() => window.api.localLibrary.state())
  return !x.scanning && x.tracks === 5 ? x : null
}, 30000)
await win.locator('[data-testid=login-local]').click()
await until(async () => (await win.locator('input[name="url"]').count()) === 0, 10000)
await win.evaluate(() => window.__cp.settings.getState().set({ showQuality: true, gapless: true }))

const album = (await json('search3', { query: '', songCount: 10 })).searchResult3.song.sort((a, b) => a.track - b.track)
const [a16, a24, aac, b16, b24] = album
console.log(`songs: ${album.map((x) => `${x.title} ${x.bitRate} kbps`).join(', ')}`)

await t('stream of ALAC (format asked): FLAC from the cache', async () => {
  const r = await api('stream', { id: a16.id, format: 'opus' })
  ok(r.status === 200 && r.headers.get('content-type') === 'audio/flac', `${r.status} ${r.headers.get('content-type')}`)
  await r.arrayBuffer()
  ok(cacheFiles().length === 1, `cache: ${cacheFiles()}`)
})
await t('stream of ALAC as raw (mpv engine): the original file', async () => {
  const r = await api('stream', { id: a16.id, format: 'raw' })
  ok(r.headers.get('content-type') === 'audio/mp4', r.headers.get('content-type'))
  await r.arrayBuffer()
})
await t('download of ALAC: the original file', async () => {
  const r = await api('download', { id: a16.id, format: 'opus' })
  const size = (await r.arrayBuffer()).byteLength
  ok(size === fs.statSync(path.join(music, '01 alac16.m4a')).size, `size ${size}`)
})
await t('stream of AAC (format asked): the original, not converted', async () => {
  const r = await api('stream', { id: aac.id, format: 'm4a' })
  ok(r.headers.get('content-type') === 'audio/mp4', r.headers.get('content-type'))
  await r.arrayBuffer()
})
// Start from an empty cache for the playback checks.
fs.rmSync(cache, { recursive: true, force: true })

await t('24-bit 96 kHz ALAC: plays (first play converts)', async () => {
  const t0 = Date.now()
  await playList([a24])
  const a = await playing(a24.title)
  ok(a, JSON.stringify(await audio()))
  console.log(`      first play started after ${Date.now() - t0} ms`)
})
await t('24-bit 96 kHz ALAC: seeking works', async () => {
  await win.evaluate(() => {
    const el = document.querySelector('audio[data-testid="player-song-audio"]')
    el.currentTime = el.duration * 0.6
  })
  await sleep(1500)
  const a = await audio()
  ok(a.time > a.duration * 0.55 && !a.paused, `${a.time} of ${a.duration}`)
})
await t('player bar: ALAC, 24-bit 96 kHz, Hi-Res, converted to FLAC', async () => {
  const a = await audio()
  ok(/ALAC · HI-RES/i.test(a.quality) && /24-bit/.test(a.quality) && /Converted to FLAC/.test(a.quality), a.quality)
})
await t('16-bit 44.1 kHz ALAC: plays, then seeking works', async () => {
  await playList([a16])
  ok(await playing(a16.title), JSON.stringify(await audio()))
  await win.evaluate(() => {
    const el = document.querySelector('audio[data-testid="player-song-audio"]')
    el.currentTime = el.duration * 0.7
  })
  await sleep(1500)
  const a = await audio()
  ok(a.time > a.duration * 0.65 && !a.paused, `${a.time} of ${a.duration}`)
})
let before
await t('second play: from the cache (same files, nothing converted again)', async () => {
  before = Object.fromEntries(cacheFiles().map((n) => [n, inode(n)]))
  ok(Object.keys(before).length === 2, `cache: ${Object.keys(before)}`)
  const t0 = Date.now()
  await playList([a24])
  ok(await playing(a24.title, 0.3), JSON.stringify(await audio()))
  console.log(`      second play started after ${Date.now() - t0} ms`)
  const now = Object.fromEntries(cacheFiles().map((n) => [n, inode(n)]))
  ok(JSON.stringify(now) === JSON.stringify(before), `${JSON.stringify(before)} -> ${JSON.stringify(now)}`)
})
await t('two ALAC songs in a row with gapless on: the second plays', async () => {
  fs.rmSync(cache, { recursive: true, force: true })
  await playList([b16, b24])
  ok(await playing(b16.title), 'first did not start')
  await win.evaluate(() => {
    const el = document.querySelector('audio[data-testid="player-song-audio"]')
    el.currentTime = el.duration - 6
  })
  // The next song is converted while this one plays.
  ok(await until(() => cacheFiles().length === 2, 15000), `cache: ${cacheFiles()}`)
  ok(await until(async () => (await audio()).current === b24.title, 20000), 'no step to the second song')
  ok(await playing(b24.title, 1), JSON.stringify(await audio()))
})
await t('AAC .m4a still plays as it is', async () => {
  const n = cacheFiles().length
  await playList([aac])
  ok(await playing(aac.title), JSON.stringify(await audio()))
  ok(cacheFiles().length === n, 'AAC was converted')
})
await t('no page errors', () => ok(s.errors.length === 0, s.errors.join(' | ')))
before = Object.fromEntries(cacheFiles().map((n) => [n, inode(n)]))
await s.close()

// ---------------------------------------------------------------- restart
await start()
await t('after a restart: plays from the same cache files', async () => {
  await playList([b16])
  ok(await playing(b16.title), JSON.stringify(await audio()))
  const now = Object.fromEntries(cacheFiles().map((n) => [n, inode(n)]))
  ok(JSON.stringify(now) === JSON.stringify(before), `${JSON.stringify(before)} -> ${JSON.stringify(now)}`)
})
await s.close()

// ---------------------------------------------------------------- no mpv
fs.rmSync(cache, { recursive: true, force: true })
await start({ env: { RIMELIGHT_MPV: '/nonexistent' } })
await t('no mpv: the app says ALAC needs mpv (not a crash or hang)', async () => {
  await playList([a16, aac])
  const msg = await until(() =>
    win.evaluate(() => (document.body.innerText.match(/Playing ALAC needs mpv[^\n]*/) ?? [''])[0]),
  20000)
  ok(msg === 'Playing ALAC needs mpv (sudo dnf install mpv)', JSON.stringify(msg))
})
await t('no mpv: playback moves on to the next song', async () => {
  ok(await playing(aac.title), JSON.stringify(await audio()))
})
await t('no mpv: nothing in the cache', () => ok(cacheFiles().length === 0, `${cacheFiles()}`))
await s.close()

// ------------------------------------------- mpv that can't convert
// As on Windows if the bundled mpv had no encoding support: mpv runs and fails.
await start({ env: { RIMELIGHT_MPV: '/bin/false' } })
await t('mpv fails to convert: a clear message, then the next song', async () => {
  await playList([a16, aac])
  const msg = await until(() =>
    win.evaluate(() => (document.body.innerText.match(/mpv couldn't convert[^\n]*/) ?? [''])[0]),
  20000)
  ok(msg, 'no message')
  ok(await playing(aac.title), JSON.stringify(await audio()))
  ok(cacheFiles().length === 0, `${cacheFiles()}`)
})
await s.close()

// ---------------------------------------------------------------- mpv engine
await start({ engine: 'mpv' })
await t('mpv engine: ALAC plays as it is (nothing converted)', async () => {
  await playList([a24])
  const a = await until(async () => {
    const st = await win.evaluate(() => {
      const p = window.__cp.player.getState()
      return { title: p.songlist.currentSong?.title, time: p.playerProgress.progress ?? 0, playing: p.playerState.isPlaying }
    })
    return st.title === a24.title && st.playing && st.time >= 1 ? st : null
  })
  ok(a, 'mpv did not play')
  ok(cacheFiles().length === 0, `${cacheFiles()}`)
})
await s.close()

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
