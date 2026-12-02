// A pretend sound card for the mpv engine: mpv's "pcm" output writes WAV into
// a FIFO (RIMELIGHT_MPV_PCM_FILE, with the device mapped to "pcm" through
// RIMELIGHT_MPV_DEVICE_MAP), and this reads it at real-time pace.
//
// Why: mpv's pcm output is not timed. Writing to a plain file, mpv plays a
// song 20x faster than real time, so nothing that depends on time (queue
// edits while a song plays, prefetching, the device running dry while the
// next file opens) would behave as it does on a sound card. Here the reader
// takes only the frames that are due by the clock, so mpv blocks on the full
// FIFO and plays in real time. When the reader needs frames and mpv has none
// (an underrun), the reader records silence, as a device would play it.
//
// Each time mpv opens its output it writes a WAV header: that starts a new
// segment (the rate or format may change there; the time between segments is
// how long the device was closed).
//
// Usage: const sink = startPcmSink(fifoPath); ... sink.segments; sink.stop()
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const RIFF = Buffer.from('RIFF')

function parseHeader(buf) {
  // RIFF <size> WAVE, then chunks up to "data" <size>.
  if (buf.length < 12) return null
  if (buf.toString('latin1', 8, 12) !== 'WAVE') return { bad: true }
  let off = 12
  let fmt = null
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'data') {
      if (!fmt) return { bad: true }
      return { fmt, length: off + 8 }
    }
    if (off + 8 + size > buf.length) return null
    if (id === 'fmt ') {
      const tag = buf.readUInt16LE(off + 8)
      const channels = buf.readUInt16LE(off + 10)
      const rate = buf.readUInt32LE(off + 12)
      const bits = buf.readUInt16LE(off + 22)
      let float = tag === 3
      if (tag === 0xfffe && size >= 40) {
        // WAVE_FORMAT_EXTENSIBLE: the sub-format GUID starts with the tag.
        float = buf.readUInt16LE(off + 8 + 24) === 3
      }
      fmt = { channels, rate, bits, float, frameBytes: (channels * bits) / 8 }
    }
    off += 8 + size + (size & 1)
  }
  return null
}

export function startPcmSink(fifo, { tickMs = 4, pipeBytes = 8192 } = {}) {
  fs.rmSync(fifo, { force: true })
  execFileSync('mkfifo', [fifo])
  // Read and write: the FIFO never reports end-of-file when mpv closes it
  // (mpv reopens it when the output format changes).
  const fd = fs.openSync(fifo, fs.constants.O_RDWR | fs.constants.O_NONBLOCK)
  // mpv's pcm output reports no delay: mpv counts a frame as played once it
  // is in the FIFO. With Linux's default 64 KiB pipe that is up to 0.7 s
  // early (a song "ends" in mpv while the device still has 0.7 s to play),
  // which would hide any pause between songs. 8 KiB (93 ms of 44.1 kHz
  // 16-bit mono) is about the buffer of a real device; with 4 KiB mpv
  // doesn't refill in time and the rig itself causes underruns. Node can't
  // call fcntl; Python can (F_SETPIPE_SZ = 1031, applies to the whole pipe).
  execFileSync('python3', [
    '-c',
    'import fcntl,os,sys; f=os.open(sys.argv[1], os.O_RDWR|os.O_NONBLOCK); fcntl.fcntl(f, 1031, int(sys.argv[2])); os.close(f)',
    fifo,
    String(pipeBytes),
  ])
  const segments = []
  let seg = null
  let carry = Buffer.alloc(0)
  const scratch = Buffer.alloc(4 << 20)
  let stopped = false

  const read = (max) => {
    try {
      const n = fs.readSync(fd, scratch, 0, Math.min(max, scratch.length), null)
      return Buffer.from(scratch.subarray(0, n))
    } catch (e) {
      if (e.code === 'EAGAIN') return Buffer.alloc(0)
      throw e
    }
  }

  // A header from mpv starts on a frame boundary (mpv writes whole frames),
  // and buf always starts on one: look for "RIFF....WAVE" only there.
  const findHeader = (buf, step) => {
    let at = buf.indexOf(RIFF)
    while (at >= 0) {
      const aligned = at % step === 0
      const wave = buf.length < at + 12 || buf.toString('latin1', at + 8, at + 12) === 'WAVE'
      if (aligned && wave) return at
      at = buf.indexOf(RIFF, at + 1)
    }
    return -1
  }

  // Splits incoming bytes into segment data and headers.
  const take = (bytes) => {
    let buf = carry.length ? Buffer.concat([carry, bytes]) : bytes
    carry = Buffer.alloc(0)
    while (buf.length) {
      if (seg) {
        const step = seg.fmt.frameBytes
        const at = findHeader(buf, step)
        const end = at < 0 ? buf.length : at
        const usable = end - (end % step)
        if (usable > 0) addData(buf.subarray(0, usable))
        if (at < 0) {
          carry = Buffer.from(buf.subarray(usable))
          return
        }
        buf = buf.subarray(at)
      } else {
        const at = findHeader(buf, 1)
        if (at < 0) return // bytes before the first header: ignore
        buf = buf.subarray(at)
      }
      const h = parseHeader(buf)
      if (h === null) {
        carry = Buffer.from(buf) // the rest of the header is still coming
        return
      }
      if (h.bad) return
      seg = {
        fmt: h.fmt,
        headerAt: Date.now(),
        startAt: null,
        played: 0,
        dataFrames: 0,
        lastDataEnd: null,
        events: [],
      }
      segments.push(seg)
      buf = buf.subarray(h.length)
    }
  }

  const addData = (b) => {
    const frames = b.length / seg.fmt.frameBytes
    if (seg.startAt === null) seg.startAt = Date.now()
    seg.events.push({ kind: 'data', frames, buf: Buffer.from(b) })
    seg.played += frames
    seg.dataFrames += frames
    seg.lastDataEnd = seg.played
  }

  const tick = () => {
    if (stopped) return
    if (!seg || seg.startAt === null) {
      // Waiting for a header or the first frames: take what is there.
      take(read(pipeBytes))
      return
    }
    const due = Math.floor(((Date.now() - seg.startAt) / 1000) * seg.fmt.rate)
    let want = due - seg.played
    while (want > 0) {
      const before = seg
      const got = read(want * seg.fmt.frameBytes)
      if (!got.length) break
      const playedBefore = seg.played
      take(got)
      if (seg !== before) return // a new segment (header) began
      want -= seg.played - playedBefore
      if (seg.played === playedBefore) break
    }
    if (want > 0 && seg.startAt !== null) {
      // Nothing to play: the device plays silence.
      const last = seg.events.at(-1)
      if (last?.kind === 'silence') last.frames += want
      else seg.events.push({ kind: 'silence', frames: want, at: seg.played })
      seg.played += want
    }
  }
  const timer = setInterval(tick, tickMs)

  return {
    segments,
    stop() {
      stopped = true
      clearInterval(timer)
      try {
        fs.closeSync(fd)
      } catch {}
      fs.rmSync(fifo, { force: true })
    },
    /** Forget what was played so far (keeps the open segment's format). */
    reset() {
      const open = seg
      segments.length = 0
      if (open) {
        const fresh = {
          ...open,
          headerAt: Date.now(),
          startAt: open.startAt === null ? null : Date.now(),
          played: 0,
          dataFrames: 0,
          lastDataEnd: null,
          events: [],
        }
        seg = fresh
        segments.push(fresh)
      }
    },
  }
}

/**
 * One channel of a segment as numbers in -1..1, with the silence the device
 * played on underruns. Trailing silence (after the last frame mpv wrote) is
 * left out: that is the time the device stood idle or was being reopened.
 */
export function segmentSamples(seg, channel = 0) {
  const { fmt } = seg
  const total = seg.lastDataEnd ?? 0
  const out = new Float64Array(total)
  const inserted = new Uint8Array(total)
  let i = 0
  const bps = fmt.bits / 8
  for (const ev of seg.events) {
    if (i >= total) break
    if (ev.kind === 'silence') {
      const n = Math.min(ev.frames, total - i)
      inserted.fill(1, i, i + n)
      i += n
      continue
    }
    for (let f = 0; f < ev.frames && i < total; f++, i++) {
      const o = f * fmt.frameBytes + channel * bps
      let v
      if (fmt.float) v = bps === 8 ? ev.buf.readDoubleLE(o) : ev.buf.readFloatLE(o)
      else if (bps === 2) v = ev.buf.readInt16LE(o) / 32768
      else if (bps === 3) v = ev.buf.readIntLE(o, 3) / 8388608
      else v = ev.buf.readInt32LE(o) / 2147483648
      out[i] = v
    }
  }
  return { samples: out, inserted, rate: fmt.rate }
}

/** Wall-clock time (ms) at which a segment played its last written frame. */
export function lastDataPlayedAt(seg) {
  if (seg.startAt === null || seg.lastDataEnd === null) return null
  return seg.startAt + (seg.lastDataEnd / seg.fmt.rate) * 1000
}
