// .m4a with the built-in engine, in the built app (pnpm electron:build first),
// against a fake Subsonic server that streams real files made with ffmpeg:
//   - AAC .m4a plays as the original (no format=opus)
//   - ALAC .m4a is asked for as Opus and plays
//   - an ALAC file that looks like AAC (bitrate under 500 kbps) fails as the
//     original once, then plays as Opus on the retry
// The fake server sends the original file, or a ready-made Opus file when
// the app asks for format=opus (as Navidrome would convert it).
// Usage: xvfb-run -a node tools/dev-rig/e2e-m4a.mjs   (needs ffmpeg)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { launch, login, sleep } from './perf/lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-m4a-'))
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a])
// 20 s of a tone over loud noise, so ALAC lands where real music does
// (700-1000 kbps at 16-bit 44.1 kHz) instead of compressing it away.
const src = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20:sample_rate=44100',
  '-f', 'lavfi', '-i', 'anoisesrc=color=white:duration=20:sample_rate=44100:amplitude=0.6',
  '-filter_complex', 'amix=inputs=2,aformat=channel_layouts=stereo']
ff(...src, '-c:a', 'aac', '-b:a', '256k', path.join(dir, 'aac.m4a'))
ff(...src, '-c:a', 'alac', '-sample_fmt', 's16p', path.join(dir, 'alac.m4a'))
ff('-i', path.join(dir, 'alac.m4a'), '-c:a', 'libopus', '-b:a', '160k', path.join(dir, 'alac.opus'))
const kbps = (f) => Math.round((fs.statSync(path.join(dir, f)).size * 8) / 20 / 1000)

const song = (id, title, file, bitRate) => ({
  id, title, file, bitRate,
  artist: 'Rig', artistId: 'ar1', album: 'M4A', albumId: 'al1',
  duration: 20, suffix: 'm4a', contentType: 'audio/mp4',
  bitDepth: 16, samplingRate: 44100, isDir: false, type: 'music',
})
const songs = [
  song('s-aac', 'AAC song', 'aac.m4a', kbps('aac.m4a')),
  song('s-alac', 'ALAC song', 'alac.m4a', kbps('alac.m4a')),
  // An ALAC file whose bitrate looks like AAC: the safety net's case.
  song('s-alac-low', 'ALAC that looks like AAC', 'alac.m4a', 400),
]
const byId = Object.fromEntries(songs.map((s) => [s.id, s]))

// ---------------------------------------------------------------- fake server
const streams = []
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://fake')
  const endpoint = url.pathname.split('/').pop().replace('.view', '')
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': 'content-length, content-range, accept-ranges',
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }
  if (endpoint === 'stream') {
    const s = byId[url.searchParams.get('id')]
    const format = url.searchParams.get('format') ?? ''
    const range = req.headers.range ?? ''
    if (!range.startsWith('bytes=0-1') || streams.length === 0 || streams.at(-1).id !== s?.id)
      streams.push({ id: s?.id, format, range })
    if (!s) {
      res.writeHead(404, cors)
      return res.end()
    }
    const opus = format === 'opus'
    const file = path.join(dir, opus ? 'alac.opus' : s.file)
    const data = fs.readFileSync(file)
    const type = opus ? 'audio/ogg' : 'audio/mp4'
    const m = range.match(/bytes=(\d+)-(\d*)/)
    if (m) {
      const start = Number(m[1])
      const end = m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
      res.writeHead(206, {
        ...cors,
        'content-type': type,
        'accept-ranges': 'bytes',
        'content-range': `bytes ${start}-${end}/${data.length}`,
        'content-length': end - start + 1,
      })
      return res.end(data.subarray(start, end + 1))
    }
    res.writeHead(200, { ...cors, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': data.length })
    return res.end(data)
  }
  if (endpoint === 'getCoverArt') {
    res.writeHead(404, cors)
    return res.end()
  }
  const extra = { getSong: { song: byId[url.searchParams.get('id')] } }[endpoint] ?? {}
  res.writeHead(200, { ...cors, 'content-type': 'application/json' })
  res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.64.2', openSubsonic: true, ...extra } }))
})
await new Promise((r) => fake.listen(0, '127.0.0.1', r))
const SERVER = `http://127.0.0.1:${fake.address().port}`

// ---------------------------------------------------------------- app
let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}
const ok = (v, msg) => {
  if (!v) throw new Error(msg)
}

const s = await launch({ engine: 'html', fresh: true, login: false, userData: path.join(dir, 'userdata'), size: [1280, 800] })
const { win } = s
await login(win, SERVER)
await win.waitForFunction(() => !!window.__cp, null, { timeout: 30000 })
await win.evaluate(() => window.__cp.settings.getState().set({ showQuality: true, gapless: false }))

const audio = () =>
  win.evaluate(() => {
    const el = document.querySelector('audio[data-testid="player-song-audio"]')
    const st = window.__cp.player.getState()
    return {
      src: el?.currentSrc ?? '',
      time: el?.currentTime ?? 0,
      paused: el?.paused ?? true,
      error: el?.error?.code ?? null,
      ready: el?.readyState ?? -1,
      net: el?.networkState ?? -1,
      storePlaying: st.playerState.isPlaying,
      current: st.songlist.currentSong?.id ?? null,
      playbackError: st.playerState.playbackError?.songId ?? null,
      quality: document.querySelector('[data-testid="track-quality"]')?.textContent ?? '',
    }
  })

/** Plays the song alone and waits until it has played 2 s (or 20 s pass). */
async function play(id) {
  streams.length = 0
  await win.evaluate((x) => {
    const p = window.__cp.player.getState()
    p.actions.setSongList([x], 0)
    p.actions.setPlayingState(true)
  }, byId[id])
  const until = Date.now() + 20000
  let a = await audio()
  while (Date.now() < until && !(a.current === id && a.time > 2)) {
    await sleep(250)
    a = await audio()
  }
  return a
}
const formats = (id) => streams.filter((x) => x.id === id).map((x) => x.format)

console.log(`files: aac ${kbps('aac.m4a')} kbps, alac ${kbps('alac.m4a')} kbps`)

const aac = await play('s-aac')
await t('AAC .m4a: plays', () => ok(aac.time > 2 && aac.error === null, JSON.stringify(aac)))
await t('AAC .m4a: asked for as the original (format=m4a, never opus)', () => {
  const f = formats('s-aac')
  ok(f.length > 0 && f.every((x) => x === 'm4a'), `requests: ${JSON.stringify(f)}`)
})
await t('AAC .m4a: player bar says M4A, nothing converted', () =>
  ok(/M4A/.test(aac.quality) && !/Converted|OPUS/.test(aac.quality), aac.quality))

const alac = await play('s-alac')
await t('ALAC: plays', () => ok(alac.time > 2 && alac.error === null, JSON.stringify(alac)))
await t('ALAC: asked for as Opus from the first request', () => {
  const f = formats('s-alac')
  ok(f.length > 0 && f.every((x) => x === 'opus'), `requests: ${JSON.stringify(f)}`)
})
await t('ALAC: player bar says ALAC and Converted to OPUS', () =>
  ok(/ALAC/.test(alac.quality) && /Converted to OPUS/.test(alac.quality), alac.quality))

const low = await play('s-alac-low')
await t('ALAC that looks like AAC: plays in the end', () =>
  ok(low.time > 2 && low.error === null && low.playbackError === null, JSON.stringify(low)))
await t('ALAC that looks like AAC: original first, then Opus on the retry', () => {
  const f = formats('s-alac-low')
  const firstOpus = f.indexOf('opus')
  ok(f[0] === 'm4a' && firstOpus > 0 && f.slice(firstOpus).every((x) => x === 'opus'), `requests: ${JSON.stringify(f)}`)
})
await t('ALAC that looks like AAC: no "Couldn\'t play", same song still current', () =>
  ok(low.current === 's-alac-low' && low.playbackError === null, JSON.stringify(low)))

// The one expected error: the safety-net song's first load, as the original.
await t('no other page errors', () => {
  const other = s.errors.filter((e) => !/Audio load error .*s-alac-low&format=m4a/.test(e))
  ok(other.length === 0 && s.errors.length === 1, s.errors.join(' | '))
})

await s.close()
fake.close()
fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
