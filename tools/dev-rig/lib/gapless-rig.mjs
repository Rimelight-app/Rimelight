// Shared by gapless-measure.mjs and e2e-gapless.mjs: starts Rimelight on the
// rig with the gapless probes, plays the tone albums and measures each cut.
//
// mpv engine: the pretend USB DAC (fake EW200) plays on mpv's pcm output into
// a FIFO that lib/pcm-sink.mjs reads at real-time pace; the cuts are checked
// sample by sample (lib/gap-analysis.mjs). Built-in engine: the level probe
// on the audio graph (window.__cp.levelProbe) gives per-millisecond levels.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { api, go, launch, login, RIG, sleep } from '../perf/lib.mjs'
import {
  compareToReference,
  decodeReference,
  gapsAtCuts,
  levelGaps,
} from './gap-analysis.mjs'
import { lastDataPlayedAt, segmentSamples, startPcmSink } from './pcm-sink.mjs'

export const EW200 = 'alsa:hw:CARD=SIMGOT,DEV=0'
export const TONE_DIR = path.join(RIG, 'music', 'Rig Gapless')
export const ALBUMS = {
  flac: {
    name: 'Rig Gapless',
    tracks: ['Gapless 1', 'Gapless 2', 'Gapless 3'],
    files: [1, 2, 3].map((i) => path.join(TONE_DIR, 'Rig Gapless', `0${i} - Gapless ${i}.flac`)),
    format: 's16',
    rateStep: 'Gapless 4 (96 kHz)',
  },
  mp3: {
    name: 'Rig Gapless MP3',
    tracks: ['Gapless MP3 1', 'Gapless MP3 2', 'Gapless MP3 3'],
    files: [1, 2, 3].map((i) => path.join(TONE_DIR, 'Rig Gapless MP3', `0${i} - Gapless MP3 ${i}.mp3`)),
    format: 'f64',
    rateStep: null,
  },
}

export async function albumId(name) {
  const r = await api('search3', { query: name, albumCount: 20, songCount: 0, artistCount: 0 })
  const a = (r.searchResult3.album ?? []).find((x) => x.name === name)
  if (!a) throw new Error(`album "${name}" not on the server (run tools/dev-rig/setup.sh)`)
  return a.id
}

/**
 * Starts the app. engine: 'mpv' | 'html'. With mpv, the EW200 plays into the
 * pcm sink (returned as `sink`). mpvBin: another mpv (e.g. a newer build).
 */
/**
 * pcm: false plays the EW200 on mpv's null output (real time) instead of the
 * pcm sink. The pcm output is untimed: mpv writes to it from its core
 * thread, which then waits on the paced FIFO, so property updates and IPC
 * replies come late; fine for sample checks, not for checks that act while a
 * song plays.
 */
export async function launchGapless({ engine, userData, mpvBin, env = {}, size, server, fresh = true, signIn = true, pcm = true } = {}) {
  let sink = null
  const extra = { ...env }
  let traceFile = null
  if (engine === 'mpv') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-pcm-'))
    const fifo = path.join(dir, 'out.wav')
    traceFile = path.join(dir, 'mpv-trace.jsonl')
    extra.RIMELIGHT_MPV_TRACE = traceFile
    if (pcm) {
      sink = startPcmSink(fifo)
      extra.RIMELIGHT_MPV_DEVICE_MAP = `alsa/hw:CARD=SIMGOT,DEV=0=pcm;auto=null`
      extra.RIMELIGHT_MPV_PCM_FILE = fifo
    } else {
      extra.RIMELIGHT_MPV_DEVICE_MAP = `alsa/hw:CARD=SIMGOT,DEV=0=null;auto=null`
    }
    if (mpvBin) extra.RIMELIGHT_MPV = mpvBin
  }
  const s = await launch({
    engine,
    userData: userData ?? path.join(RIG, `userdata-gapless-${engine}`),
    fresh,
    env: extra,
    size,
    login: false,
  })
  if (signIn) await login(s.win, server)
  if (engine === 'mpv') {
    await s.win.evaluate((key) => {
      window.__cp.bitPerfect.getState().set({ device: key, deviceName: 'SIMGOT EW200' })
    }, EW200)
  }
  return {
    ...s,
    sink,
    /** mpv commands and events since `t` (ms), from RIMELIGHT_MPV_TRACE. */
    trace: (t = 0) =>
      traceFile && fs.existsSync(traceFile)
        ? fs
            .readFileSync(traceFile, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l))
            .filter((e) => e.t >= t)
        : [],
    close: async () => {
      await s.close()
      sink?.stop()
    },
  }
}

export const state = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return {
      title: p.songlist.currentSong?.title ?? null,
      id: p.songlist.currentSong?.id ?? null,
      index: p.songlist.currentSongIndex,
      length: p.songlist.currentList.length,
      playing: p.playerState.isPlaying,
      progress: p.playerProgress.progress,
      out: window.__cp.mpv.getState().output,
    }
  })

export async function until(fn, ms = 8000, step = 100) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await fn()
    if (last) return last
    await sleep(step)
  }
  return last
}

/** Opens the album page and double-clicks a song (plays the album from it). */
export async function playFrom(win, album, title) {
  await go(win, `/library/albums/${await albumId(album)}`, 1500)
  await win.getByText(title, { exact: true }).first().dblclick()
  const ok = await until(async () => {
    const s = await state(win)
    return s.title === title && s.playing
  }, 10000)
  if (!ok) throw new Error(`"${title}" did not start`)
}

/** Waits until the queue stopped at its end (or `title` plays, if given). */
export async function waitForEnd(win, ms = 60000) {
  return until(async () => {
    const s = await state(win)
    return s.index === s.length - 1 && !s.playing ? s : null
  }, ms, 250)
}

/**
 * The pcm sink's segments as one timeline per format: consecutive segments
 * with the same format are joined, with the time the device was closed in
 * between as silence (marked as inserted).
 */
export function timelines(segments) {
  const out = []
  let cur = null
  let prev = null
  for (const seg of segments) {
    if (seg.lastDataEnd === null) continue
    const { samples, inserted, rate } = segmentSamples(seg)
    const same =
      cur &&
      prev.fmt.rate === seg.fmt.rate &&
      prev.fmt.bits === seg.fmt.bits &&
      prev.fmt.float === seg.fmt.float &&
      prev.fmt.channels === seg.fmt.channels
    if (same) {
      const closedMs = seg.startAt - lastDataPlayedAt(prev)
      const pad = Math.max(0, Math.round((closedMs / 1000) * rate))
      const s2 = new Float64Array(cur.samples.length + pad + samples.length)
      const i2 = new Uint8Array(s2.length)
      s2.set(cur.samples)
      i2.set(cur.inserted)
      i2.fill(1, cur.samples.length, cur.samples.length + pad)
      s2.set(samples, cur.samples.length + pad)
      i2.set(inserted, cur.samples.length + pad)
      cur.samples = s2
      cur.inserted = i2
      cur.reopens++
      cur.endAt = lastDataPlayedAt(seg)
    } else {
      cur = {
        fmt: seg.fmt,
        rate,
        samples,
        inserted,
        reopens: 0,
        startAt: seg.startAt,
        endAt: lastDataPlayedAt(seg),
      }
      out.push(cur)
    }
    prev = seg
  }
  return out
}

/**
 * Splits a timeline into what mpv wrote (data) and the silence the device
 * played because nothing was there (underruns, or the device closed and
 * reopened between songs), each run of silence placed at the data sample it
 * came before.
 */
export function splitTimeline(line) {
  const data = new Float64Array(line.samples.length)
  const runs = []
  let n = 0
  let run = null
  for (let i = 0; i < line.samples.length; i++) {
    if (line.inserted[i]) {
      if (!run) {
        run = { at: n, samples: 0 }
        runs.push(run)
      }
      run.samples++
    } else {
      run = null
      data[n++] = line.samples[i]
    }
  }
  return { data: data.subarray(0, n), runs }
}

/**
 * mpv: sample-level result of one pass through an album's tone cuts. A cut's
 * gap = the silence the device played there (in samples of 44.1 kHz) plus
 * any samples mpv wrote out of place there (a data shift). Silence away from
 * the cuts is reported apart (the rig's own timing, not a song change).
 */
/**
 * What mpv did between songs (from the trace): for each song change, the
 * time from the end of one file (end-file) to the next file playing
 * (playback-restart). On a sound card that reports its delay, mpv only ends
 * a file once its last sample has played, so this is about the silence a
 * listener hears when the next song is loaded only then.
 */
export function mpvIdleBetweenFiles(trace) {
  const out = []
  let endAt = null
  for (const e of trace) {
    if (!e.ev) continue
    if (e.ev.event === 'end-file' && e.ev.reason === 'eof') endAt = e.t
    if (e.ev.event === 'playback-restart' && endAt !== null) {
      out.push(e.t - endAt)
      endAt = null
    }
  }
  return out
}

export function analyseMpvPass(sink, album) {
  const a = ALBUMS[album]
  const lines = timelines(sink.segments)
  const main = lines.find((l) => l.rate === 44100)
  if (!main) return { error: 'nothing played at 44.1 kHz', lines: lines.length }
  const { ref, cuts } = decodeReference(a.files, { format: a.format })
  const tol = a.format === 's16' ? 1.5 / 32768 : 1e-4
  const { data, runs } = splitTimeline(main)
  const r = compareToReference(data, ref, { tol })
  const start = r.start ?? 0
  const near = 2205
  const gaps = gapsAtCuts(r, cuts, 44100, near).map((g) => {
    const silence = runs
      .filter((x) => Math.abs(x.at - start - g.cut) <= near)
      .reduce((acc, x) => acc + x.samples, 0)
    const samples = silence + g.shiftSamples
    return { ...g, silence, dataShift: g.shiftSamples, shiftSamples: samples, ms: (samples / 44100) * 1000 }
  })
  const elsewhere = runs
    .filter((x) => x.at > start && x.at < start + ref.length && cuts.every((c) => Math.abs(x.at - start - c) > near))
    .reduce((acc, x) => acc + x.samples, 0)
  const result = {
    matched: r.matched,
    refLength: ref.length,
    complete: !r.lost && r.matched >= ref.length - 1,
    reopens: main.reopens,
    silenceElsewhere: elsewhere,
    gaps,
  }
  if (a.rateStep) {
    const hi = lines.find((l) => l.rate === 96000)
    result.rateStep = hi
      ? { ms: Math.round(hi.startAt - main.endAt), rate: hi.rate, bits: hi.fmt.bits }
      : null
  }
  return result
}

/** Song ids of an album, in order. */
export async function albumSongIds(name) {
  const r = await api('getAlbum', { id: await albumId(name) })
  return r.album.song.sort((a, b) => a.track - b.track).map((s) => s.id)
}

/**
 * Built-in engine: levels around the song changes to `cutIds` (the songs
 * after each cut) since context time `from` (window.__cp.levelProbe).
 */
export async function analyseHtmlPass(win, from, cutIds) {
  const { levels, marks } = await win.evaluate((t) => window.__cp.levelProbe.read(t), from)
  const cuts = cutIds.map((id) => marks.find((m) => m.label === id)?.t ?? null)
  const found = cuts.filter((t) => t !== null)
  const res = levelGaps(levels, found, { around: 0.5, after: 3 })
  return cutIds.map((id, i) => (cuts[i] === null ? { id, missing: true } : { id, ...res[found.indexOf(cuts[i])] }))
}
