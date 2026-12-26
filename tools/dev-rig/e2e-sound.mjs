// What comes out of the built-in engine, measured behind its last node: the
// volume, the equaliser, the preamp, mono and ReplayGain change a tone by as
// much as they say, also for the song that follows (0.8.0). The songs are a
// tone made here (1 kHz, left only): the answer to "stream" is replaced.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-sound.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const RATE = 44100
const SECONDS = 40
/** 16 bit stereo WAV: 1 kHz at a quarter of full scale on the left. */
function tone() {
  const data = Buffer.alloc(RATE * SECONDS * 4)
  for (let i = 0; i < RATE * SECONDS; i++) data.writeInt16LE(Math.round(0.25 * 32767 * Math.sin((2 * Math.PI * 1000 * i) / RATE)), i * 4)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const s = await launch({ engine: 'html', userData: path.join(RIG, 'userdata-sound'), fresh: true, size: [1200, 760] })
const { win } = s
try {
  const wav = tone()
  await win.route(/\/rest\/stream/, (route) =>
    route.fulfill({ status: 200, body: wav, headers: { 'content-type': 'audio/wav', 'access-control-allow-origin': '*', 'content-length': String(wav.length) } }),
  )
  const songs = (await api('search3', { query: '', songCount: 3, albumCount: 0, artistCount: 0 })).searchResult3.song
  /** Two songs with their own ReplayGain; the second may be raised only until its peak is full scale. */
  const list = [
    { ...songs[0], suffix: 'mp3', replayGain: { trackGain: -8, trackPeak: 0.9, albumGain: -3, albumPeak: 0.9 } },
    { ...songs[1], suffix: 'mp3', replayGain: { trackGain: 12, trackPeak: 0.5, albumGain: 4, albumPeak: 0.5 } },
  ]
  await win.evaluate((l) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setVolume(100)
    a.setSongList(l, 0)
    a.setPlayingState(true)
  }, list)
  await win.waitForFunction(() => window.__cp.player.getState().playerProgress.progress >= 1, null, { timeout: 15_000 })
  await win.evaluate(() => window.__cp.levelProbe.start())
  /** Level of the last moment, in dB of full scale (a sine's peak). */
  const level = async () => {
    await sleep(500)
    const from = await win.evaluate(() => window.__cp.levelProbe.now())
    await sleep(400)
    const { levels } = await win.evaluate((f) => window.__cp.levelProbe.read(f), from)
    const peaks = levels.map((l) => l.peak).sort((a, b) => a - b)
    return 20 * Math.log10(peaks[Math.floor(peaks.length / 2)] || 1e-9)
  }
  const fx = (patch) => win.evaluate((p) => window.__cp.audioFx.getState().set(p), patch)
  const base = await level()
  check('the tone as it is', Math.abs(base - 20 * Math.log10(0.25)) < 0.3, `${base.toFixed(2)} dB`)
  const expect = async (name, want) => {
    const got = (await level()) - base
    check(name, Math.abs(got - want) < 0.35, `${got.toFixed(2)} dB, ${want.toFixed(2)} expected`)
  }
  await win.evaluate(() => window.__cp.player.getState().actions.setVolume(50))
  // The slider moves the element and the graph (as in 0.7.5): half is a quarter.
  await expect('volume 50 %', 20 * Math.log10(0.25))
  await win.evaluate(() => window.__cp.player.getState().actions.setVolume(100))
  await expect('volume 100 % again', 0)
  const flat = new Array(10).fill(0)
  await fx({ eqEnabled: true, eqGains: flat })
  await expect('equaliser on, flat', 0)
  await fx({ eqGains: flat.map((_, i) => (i === 5 ? 6 : 0)) })
  await expect('1 kHz raised by 6 dB', 6)
  await fx({ eqGains: flat.map((_, i) => (i === 5 ? -9 : 0)) })
  await expect('1 kHz lowered by 9 dB', -9)
  await fx({ eqGains: flat, preamp: -5 })
  await expect('preamp −5 dB', -5)
  await fx({ eqEnabled: false })
  await expect('equaliser off: the preamp is off, too', 0)
  await fx({ preamp: 0, mono: true })
  await expect('mono: half of the left side', 20 * Math.log10(0.5))
  await fx({ mono: false })
  await expect('stereo again', 0)
  const gain = (patch) =>
    win.evaluate((p) => {
      const { actions } = window.__cp.player.getState().settings.replayGain
      if ('on' in p) actions.setReplayGainEnabled(p.on)
      if (p.type) actions.setReplayGainType(p.type)
      if ('preAmp' in p) actions.setReplayGainPreAmp(p.preAmp)
    }, patch)
  await gain({ on: true, type: 'track' })
  await expect('ReplayGain, song: −8 dB', -8)
  await gain({ type: 'album' })
  await expect('ReplayGain, album: −3 dB', -3)
  await gain({ preAmp: 2 })
  await expect('with a preamp of 2 dB: −1 dB', -1)
  await gain({ preAmp: 0, type: 'track' })
  await win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
  await sleep(1500)
  await expect('the next song: +12 dB, held at its peak (+6.02)', 20 * Math.log10(2))
  await gain({ on: false })
  await expect('ReplayGain off', 0)
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  check('e2e-sound', false, String(e.stack ?? e).split('\n').slice(0, 3).join(' '))
} finally {
  await s.close()
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
