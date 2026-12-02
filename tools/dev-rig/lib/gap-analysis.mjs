// Measures what happens at the cuts of the gapless tone albums
// (make_library.py: one continuous 440 Hz sine cut into tracks).
//
// - compareToReference(): sample level (mpv engine, from lib/pcm-sink.mjs).
//   Walks the played samples against the reference (the tracks decoded one
//   by one and joined); every place they stop matching is an event: `shift`
//   samples later (> 0: a gap, silence or other samples in between) or
//   earlier (< 0: samples missing, a jump) the played audio matches again.
//   0 events = every sample in place.
// - levelGaps(): millisecond levels (built-in engine, from the level probe in
//   src/utils/test-hook.ts). Counts the quiet milliseconds around each song
//   change and flags milliseconds louder than one song alone (two songs
//   playing at once).
import { execFileSync } from 'node:child_process'

/** Decodes files (one channel) and joins them, as numbers in -1..1. */
export function decodeReference(files, { rate, format = 's16' } = {}) {
  const parts = files.map((f) => {
    const args = ['-v', 'error', '-i', f, '-ac', '1']
    if (rate) args.push('-ar', String(rate))
    if (format === 's16') args.push('-f', 's16le', '-')
    else if (format === 's32') args.push('-f', 's32le', '-')
    else args.push('-f', 'f64le', '-')
    const buf = execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 })
    const n = format === 's16' ? buf.length / 2 : format === 's32' ? buf.length / 4 : buf.length / 8
    const out = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      if (format === 's16') out[i] = buf.readInt16LE(i * 2) / 32768
      else if (format === 's32') out[i] = buf.readInt32LE(i * 4) / 2147483648
      else out[i] = buf.readDoubleLE(i * 8)
    }
    return out
  })
  const total = parts.reduce((a, p) => a + p.length, 0)
  const ref = new Float64Array(total)
  const cuts = []
  let at = 0
  for (const p of parts) {
    if (at) cuts.push(at)
    ref.set(p, at)
    at += p.length
  }
  return { ref, cuts }
}

const windowError = (out, i, ref, k, w) => {
  let e = 0
  for (let j = 0; j < w; j++) e += Math.abs(out[i + j] - ref[k + j])
  return e / w
}

/**
 * Smallest offset d (out index i + d) at which out matches ref from k on.
 * Smallest first: a pure tone repeats (440 Hz at 44.1 kHz: every 2205
 * samples exactly), so shifts by whole repeats match too.
 */
function realign(out, ref, i, k, { maxShift, window, tol }) {
  const w = Math.min(window, ref.length - k)
  if (w < 16) return { d: null, err: Infinity }
  let bestErr = Infinity
  for (let a = 0; a <= maxShift; a++) {
    for (const d of a === 0 ? [0] : [a, -a]) {
      if (i + d < 0 || i + d + w > out.length) continue
      const err = windowError(out, i + d, ref, k, w)
      if (err <= tol) return { d, err }
      if (err < bestErr) bestErr = err
    }
  }
  return { d: null, err: bestErr }
}

/**
 * out: played samples (Float64Array), inserted: 1 where the device played
 * silence (underrun), ref: reference. tol: largest difference that still
 * counts as the same sample (about 1.5 LSB for bit-perfect 16-bit).
 */
export function compareToReference(out, ref, opts = {}) {
  const tol = opts.tol ?? 1.5 / 32768
  const window = opts.window ?? 512
  const maxShift = opts.maxShift ?? 4410
  const inserted = opts.inserted ?? new Uint8Array(out.length)
  // Start: first place the reference's opening matches.
  let i = -1
  for (let s = 0; s + window < out.length; s++) {
    if (Math.abs(out[s] - ref[0]) > tol) continue
    if (windowError(out, s, ref, 0, window) <= tol) {
      i = s
      break
    }
  }
  if (i < 0) return { start: null, events: [], matched: 0, lost: true }
  const start = i
  let k = 0
  let matched = 0
  const events = []
  while (k < ref.length && i < out.length) {
    if (Math.abs(out[i] - ref[k]) <= tol) {
      i++
      k++
      matched++
      continue
    }
    // Back up a little: a jump can start inside values that still matched.
    const back = Math.min(8, k)
    const r = realign(out, ref, i - back, k - back, { maxShift, window, tol })
    if (r.d === null) {
      events.push({ refAt: k, outAt: i, lost: true, err: r.err })
      return { start, events, matched, lost: true }
    }
    if (r.d === 0) {
      // A single sample off (not a shift): note it and go on.
      events.push({ refAt: k, outAt: i, shift: 0, glitch: true })
      i++
      k++
      continue
    }
    let silent = 0
    for (let j = Math.max(0, i - back); j < i - back + Math.max(0, r.d); j++) silent += inserted[j]
    events.push({ refAt: k - back, outAt: i - back, shift: r.d, underrunSamples: silent })
    i = i - back + r.d
    k = k - back
    // Skip the window just matched.
    for (let j = 0; j < window && k < ref.length; j++, i++, k++) matched++
  }
  return { start, events, matched, lost: false, refLength: ref.length, end: i }
}

/** Events per cut (within `near` samples of it); shift in samples and ms. */
export function gapsAtCuts(result, cuts, rate, near = 8820) {
  return cuts.map((cut) => {
    const evs = result.events.filter((e) => Math.abs(e.refAt - cut) <= near)
    const shift = evs.reduce((a, e) => a + (e.shift ?? 0), 0)
    return {
      cut,
      events: evs.length,
      shiftSamples: shift,
      ms: (shift / rate) * 1000,
      glitches: evs.filter((e) => e.glitch).length,
      lost: evs.some((e) => e.lost),
    }
  })
}

/**
 * levels: [{t (context seconds, start of the millisecond), peak, rms}] per
 * millisecond. changes: context times of song changes. A millisecond is
 * quiet when its peak is below `quiet` x the steady peak; loud when its peak
 * is above `loud` x the steady peak (two songs at once).
 */
export function levelGaps(levels, changes, { quiet = 0.1, loud = 1.15, around = 0.6, after = around } = {}) {
  const peaks = levels.map((l) => l.peak).filter((p) => p > 0).sort((a, b) => a - b)
  const steady = peaks.length ? peaks[Math.floor(peaks.length * 0.5)] : 0
  return changes.map((tc) => {
    const win = levels.filter((l) => l.t >= tc - around && l.t <= tc + after)
    // The longest run of quiet milliseconds in the window.
    let run = 0
    let best = 0
    let bestEnd = null
    for (const l of win) {
      if (l.peak < steady * quiet) {
        run++
        if (run > best) {
          best = run
          bestEnd = l.t
        }
      } else run = 0
    }
    const loudMs = win.filter((l) => l.peak > steady * loud).length
    return { at: tc, gapMs: best, gapEndsAt: bestEnd, loudMs, steadyPeak: steady, samples: win.length }
  })
}

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) / 2)] : Number.NaN
}
