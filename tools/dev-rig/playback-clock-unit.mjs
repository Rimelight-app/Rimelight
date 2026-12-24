// The playback clock (0.7.1, src/service/playback-clock-rules.ts): pause,
// seek, rate changes, late and early reports, never going backwards except
// on a real jump, and the progress bar's keyframes.
// Usage: node tools/dev-rig/playback-clock-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const C = await import(
  pathToFileURL(path.join(root, 'src/service/playback-clock-rules.ts')).href
)
const {
  nextSegment,
  positionAt,
  timeToReach,
  pixelAt,
  pixelSpeed,
  progressKeyframes,
  STOPPED,
  DEADBAND_S,
} = C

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
const near = (a, b, eps = 0.002, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b} (±${eps})`)

/** A clock fed by `reports` ([now ms, time s, playing, rate, jump]). */
function run(reports, start = STOPPED) {
  let s = start
  for (const [now, time, playing = true, rate = 1, jump = false] of reports)
    s = nextSegment(s, { now, time, playing, rate, jump }) ?? s
  return s
}
/** Positions sampled every `step` ms from `a` to `b` while fed `reports`. */
function trace(reports, a, b, step = 5) {
  let s = STOPPED
  let i = 0
  const out = []
  const sorted = [...reports].sort((x, y) => x[0] - y[0])
  for (let now = a; now <= b; now += step) {
    while (i < sorted.length && sorted[i][0] <= now) {
      const [at, time, playing = true, rate = 1, jump = false] = sorted[i++]
      s = nextSegment(s, { now: at, time, playing, rate, jump }) ?? s
    }
    out.push([now, positionAt(s, now)])
  }
  return out
}
const monotonic = (xs) =>
  xs.every((x, k) => k === 0 || x[1] >= xs[k - 1][1] - 1e-9)

// An engine that reports every `every` ms, `late` ms after the moment it
// describes (mpv: up to 200 ms; built-in: ~250 ms).
const reportsOf = ({
  from = 0,
  start = 0,
  until = 10_000,
  every = 200,
  late = 0,
  rate = 1,
  jitter = 0,
}) => {
  const r = []
  for (let now = start + every; now <= until; now += every) {
    const j = jitter ? (((now * 7919) % 13) / 13 - 0.5) * jitter : 0
    r.push([now + late + j, from + ((now - start) / 1000) * rate, true, rate])
  }
  return r
}

t('playing from 0, reported every 200 ms: moves with real time', () => {
  const s = run([[0, 0, true, 1, true], ...reportsOf({ until: 5000 })])
  near(positionAt(s, 5100), 5.1)
})
t('between reports it keeps moving (no steps)', () => {
  const xs = trace(
    [[0, 0, true, 1, true], ...reportsOf({ until: 3000 })],
    0,
    3000,
    1,
  )
  for (let k = 1; k < xs.length; k++)
    near(xs[k][1] - xs[k - 1][1], 0.001, 0.0006, `at ${xs[k][0]} ms`)
})
t(
  'reports that arrive 120 ms late with jitter: never backwards, within 150 ms',
  () => {
    const rs = [
      [0, 0, true, 1, true],
      ...reportsOf({ until: 8000, late: 120, jitter: 60 }),
    ]
    const xs = trace(rs, 0, 8000, 2)
    assert.ok(monotonic(xs), 'went backwards')
    for (const [now, p] of xs.filter(([n]) => n > 1500))
      near(p, now / 1000, 0.15, `at ${now} ms`)
  },
)
t(
  'a report a little ahead: catches up smoothly (no jump), never backwards',
  () => {
    const s0 = run([[0, 10, true, 1, true]])
    const s1 = nextSegment(s0, {
      now: 1000,
      time: 11.2,
      playing: true,
      rate: 1,
    })
    assert.ok(s1 && !s1.jumped && s1.adjust > 0)
    near(positionAt(s1, 1000), 11.0) // starts where it was
    near(positionAt(s1, 2000), 12.2) // caught up after 1 s
    near(positionAt(s1, 3000), 13.2)
  },
)
t('a report a little behind: slows down, never backwards', () => {
  const s0 = run([[0, 10, true, 1, true]])
  const s1 = nextSegment(s0, { now: 1000, time: 10.8, playing: true, rate: 1 })
  assert.ok(s1 && !s1.jumped && s1.adjust < 0)
  const xs = []
  for (let now = 1000; now <= 3000; now += 10)
    xs.push([now, positionAt(s1, now)])
  assert.ok(monotonic(xs))
  near(positionAt(s1, 2000), 11.8)
})
t('differences under 30 ms are left alone', () => {
  const s0 = run([[0, 10, true, 1, true]])
  assert.equal(
    nextSegment(s0, {
      now: 1000,
      time: 11 + DEADBAND_S / 2,
      playing: true,
      rate: 1,
    }),
    null,
  )
})
t('pause: stops at once, where it is', () => {
  const s0 = run([[0, 10, true, 1, true]])
  const s1 = nextSegment(s0, { now: 2000, time: 12, playing: false, rate: 1 })
  near(positionAt(s1, 2000), 12)
  near(positionAt(s1, 9000), 12)
})
t(
  "pause with mpv's last report 150 ms old: stays at the bar (no step back)",
  () => {
    const s0 = run([[0, 10, true, 1, true]])
    const s1 = nextSegment(s0, {
      now: 2000,
      time: 11.85,
      playing: false,
      rate: 1,
    })
    near(positionAt(s1, 2500), 12)
  },
)
t('pause then play: moves on from the same place', () => {
  const s = run([
    [0, 10, true, 1, true],
    [2000, 12, false],
    [5000, 12, true],
  ])
  near(positionAt(s, 5000), 12)
  near(positionAt(s, 6000), 13)
})
t('seek forward and backward (jump): goes there at once', () => {
  const s0 = run([[0, 10, true, 1, true]])
  const back = nextSegment(s0, {
    now: 1000,
    time: 3,
    playing: true,
    rate: 1,
    jump: true,
  })
  near(positionAt(back, 1000), 3)
  const fwd = nextSegment(back, {
    now: 2000,
    time: 90,
    playing: true,
    rate: 1,
    jump: true,
  })
  near(positionAt(fwd, 2500), 90.5)
})
t(
  'a report far away without a seek event is a jump too (song change, gapless)',
  () => {
    const s0 = run([[0, 200, true, 1, true]])
    const s1 = nextSegment(s0, { now: 1000, time: 0.1, playing: true, rate: 1 })
    assert.ok(s1.jumped)
    near(positionAt(s1, 1000), 0.1)
  },
)
t('rate 1.5×: 1.5 s of playback per second, and rate changes', () => {
  const s = run([
    [0, 0, true, 1.5, true],
    ...reportsOf({ until: 4000, rate: 1.5 }),
  ])
  near(positionAt(s, 4000), 6)
  const s2 = nextSegment(s, { now: 4000, time: 6, playing: true, rate: 0.75 })
  near(positionAt(s2, 6000), 7.5)
})
t('when the next lyrics line is reached: timeToReach', () => {
  const s = run([[0, 10, true, 1, true]])
  near(timeToReach(s, 12.5, 1000), 2500, 0.01)
  const slow = nextSegment(s, { now: 1000, time: 10.8, playing: true, rate: 1 })
  // Slower for 1 s, then normal: reaches 13 at exactly the time it shows 13.
  const at = timeToReach(slow, 13, 1000)
  near(positionAt(slow, at), 13, 0.0005)
  const paused = run([[0, 10, false, 1, true]])
  assert.equal(timeToReach(paused, 12, 0), Number.POSITIVE_INFINITY)
  assert.equal(timeToReach(s, 5, 1000), 1000)
})
t('progress keyframes: linear to the end of the song', () => {
  const s = run([[0, 30, true, 1, true]])
  const k = progressKeyframes(s, 120, 0)
  near(k.ms, 90_000, 0.01)
  assert.deepEqual(
    k.frames.map((f) => f.map((x) => Math.round(x * 1000) / 1000)),
    [
      [0, 0.25],
      [1, 1],
    ],
  )
})
t(
  'progress keyframes with a correction: two linear parts, same path as the clock',
  () => {
    const s0 = run([[0, 30, true, 1, true]])
    const s = nextSegment(s0, { now: 1000, time: 31.5, playing: true, rate: 1 })
    const k = progressKeyframes(s, 120, 1000)
    assert.equal(k.frames.length, 3)
    // Each keyframe is where the clock is at that moment.
    for (const [off, frac] of k.frames)
      near(frac * 120, positionAt(s, 1000 + off * k.ms), 0.001)
  },
)
t('progress keyframes: paused or unknown duration', () => {
  const p = run([[0, 30, false, 1, true]])
  assert.equal(progressKeyframes(p, 120, 0).ms, 0)
  assert.equal(progressKeyframes(p, 0, 0), null)
})
t('a bar moved by a timer: every pixel once, at the moment it is reached', () => {
  const s0 = run([[0, 30, true, 1, true]])
  // With a correction: two parts at different speeds.
  const s = nextSegment(s0, { now: 1000, time: 31.5, playing: true, rate: 1 })
  const k = progressKeyframes(s, 120, 1000)
  const px = 700
  near(pixelSpeed(k, px), ((s.rate + Math.max(0, s.adjust)) / 120) * px, 0.2)
  let at = 0
  let last = pixelAt(k, px, 0).fraction
  near(last, k.frames[0][1], 1e-9)
  let moves = 0
  for (let i = 0; i < 2000; i++) {
    const { next } = pixelAt(k, px, at)
    if (next === null) break
    assert.ok(next > 0, 'it always goes on')
    // Nothing moves before that.
    assert.equal(pixelAt(k, px, at + next * 0.9).fraction, pixelAt(k, px, at).fraction)
    at += next
    const { fraction } = pixelAt(k, px, at)
    const by = (fraction - last) * px
    assert.ok(by > -1e-6 && by < 1.1, `${by} px`)
    if (by > 1e-6) moves++
    // Never ahead of the song, never more than a pixel behind it.
    const song = positionAt(s, 1000 + at) / 120
    assert.ok(song - fraction > -0.6 / px && song - fraction < 1.6 / px, `${(song - fraction) * px} px`)
    last = fraction
  }
  near(at, k.ms, 0.01)
  assert.equal(last, 1)
  assert.ok(Math.abs(moves - (1 - k.frames[0][1]) * px) <= 2, `${moves} moves`)
  assert.deepEqual(pixelAt(k, px, k.ms + 5000), { fraction: 1, next: null })
})

// followMedia with a stand-in media element and a fake clock and timers.
{
  let nowMs = 1000
  const timers = []
  globalThis.window ??= globalThis
  const realNow = performance.now.bind(performance)
  performance.now = () => nowMs
  const realSet = globalThis.setTimeout
  const realClear = globalThis.clearTimeout
  globalThis.setTimeout = (fn, ms) => timers.push({ fn, at: nowMs + ms })
  globalThis.clearTimeout = (id) => {
    if (id) timers[id - 1] = null
  }
  const advance = (ms) => {
    const end = nowMs + ms
    for (;;) {
      const i = timers.findIndex((x) => x && x.at <= end)
      if (i < 0) break
      const x = timers[i]
      timers[i] = null
      nowMs = x.at
      x.fn()
    }
    nowMs = end
  }
  // The app imports without extensions (bundler style): load a copy whose
  // import names the .ts file, next to a copy of the rules.
  const fs = await import('node:fs')
  const os = await import('node:os')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-clock-'))
  const svc = path.join(root, 'src/service')
  fs.copyFileSync(
    path.join(svc, 'playback-clock-rules.ts'),
    path.join(dir, 'playback-clock-rules.ts'),
  )
  fs.writeFileSync(
    path.join(dir, 'playback-clock.ts'),
    fs
      .readFileSync(path.join(svc, 'playback-clock.ts'), 'utf8')
      .replace("'./playback-clock-rules'", "'./playback-clock-rules.ts'"),
  )
  const { followMedia, playbackClock, STALL_MS } = await import(
    pathToFileURL(path.join(dir, 'playback-clock.ts')).href
  )
  fs.rmSync(dir, { recursive: true })
  const media = Object.assign(new EventTarget(), {
    currentTime: 10,
    paused: false,
    playbackRate: 1,
  })
  const emit = (type, time) => {
    if (time !== undefined) media.currentTime = time
    media.dispatchEvent(new Event(type))
  }
  const off = followMedia(media)
  emit('playing')
  for (let i = 1; i <= 8; i++) {
    advance(250)
    emit('timeupdate', 10 + i * 0.25)
  }
  t('reports every 250 ms: the clock runs', () => {
    assert.ok(playbackClock.segment().rate > 0)
    near(playbackClock.now(), 12, 0.05)
  })
  t(
    `no report for ${STALL_MS} ms while playing: the bars stop where it was`,
    () => {
      advance(STALL_MS + 100)
      assert.equal(playbackClock.segment().rate, 0)
      near(playbackClock.now(), 12, 0.05)
    },
  )
  t('the same position again does not restart it, a new one does', () => {
    emit('timeupdate', 12)
    assert.equal(playbackClock.segment().rate, 0)
    advance(250)
    emit('timeupdate', 12.25)
    assert.ok(playbackClock.segment().rate > 0)
  })
  t('paused: no stall (nothing reports while paused)', () => {
    media.paused = true
    emit('pause')
    advance(5000)
    assert.equal(playbackClock.segment().rate, 0)
    near(playbackClock.now(), 12.25, 0.05)
  })
  t('after stopping to follow, no timer is left', () => {
    media.paused = false
    emit('play')
    off()
    assert.equal(timers.filter(Boolean).length, 0)
  })
  performance.now = realNow
  globalThis.setTimeout = realSet
  globalThis.clearTimeout = realClear
}

console.log(`\n${passed} passed, ${failed} failed`)
