import {
  type ClockSegment,
  nextSegment,
  positionAt,
  STOPPED,
  timeToReach,
} from './playback-clock-rules'

/**
 * The app's playback clock (0.7.1): one for the playing song, shared by the
 * progress bars (player bar, fullscreen) and the synced lyrics.
 * Fed from the playing media element's events (the built-in engine's
 * <audio> and mpv's stand-in both report through them); see
 * playback-clock-rules.ts for how reports become a smooth, never-backwards
 * position.
 */

type Listener = (segment: ClockSegment) => void

let segment: ClockSegment = STOPPED
const listeners = new Set<Listener>()

function publish(next: ClockSegment | null) {
  if (!next) return
  segment = next
  for (const l of listeners) l(segment)
}

export const playbackClock = {
  /** The current segment (see positionAt). */
  segment: () => segment,
  /** Playback position now (seconds). */
  now: () => positionAt(segment, performance.now()),
  subscribe(l: Listener) {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  },
  /** The mini player has no engine: its clock is the main window's. */
  show(next: Omit<ClockSegment, 'jumped' | 'seq'>) {
    publish({ ...next, jumped: true, seq: segment.seq + 1 })
  },
  /** For the tests and the song-change path: go to `time` at once. */
  jump(time: number, playing: boolean, rate = 1) {
    publish(
      nextSegment(segment, {
        time,
        playing,
        rate,
        now: performance.now(),
        jump: true,
      }),
    )
  },
}

/**
 * Something that changes at certain places of a song (a lyrics line, a word):
 * `update` gets the place now (ms) and answers with the next one where it has
 * something to do. One timer waits for that. `update` is asked anew whenever
 * the clock changes (a seek, pause, play, a correction) and when the window
 * comes back from the background: timers there may have been held back.
 * Returns the way to stop.
 */
export function followClock(
  update: (ms: number, segment: ClockSegment) => number | undefined,
) {
  let timer = 0
  const run = () => {
    window.clearTimeout(timer)
    const now = performance.now()
    const next = update(positionAt(segment, now) * 1000, segment)
    if (next === undefined) return
    const at = timeToReach(segment, next / 1000, now)
    if (Number.isFinite(at))
      timer = window.setTimeout(run, Math.max(0, at - now))
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') run()
  }
  run()
  const off = playbackClock.subscribe(run)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    off()
    document.removeEventListener('visibilitychange', onVisible)
    window.clearTimeout(timer)
  }
}

/** A seek from a progress bar: the bars show the new place at once. */
export function jumpClock(time: number) {
  const s = playbackClock.segment()
  playbackClock.jump(time, s.rate > 0, s.rate > 0 ? s.rate : 1)
}

/** What the media elements have in common (HTMLAudioElement and mpv's). */
interface ClockMedia extends EventTarget {
  currentTime: number
  paused: boolean
  playbackRate: number
}

const EVENTS = [
  'timeupdate',
  'play',
  'playing',
  'pause',
  'waiting',
  'seeking',
  'seeked',
  'ratechange',
  'loadstart',
  'loadedmetadata',
  'emptied',
  'ended',
] as const

/**
 * Playing, but no report for this long: the stream has stalled without
 * saying so (mpv waiting for its cache sends nothing; the built-in engine
 * reports 4 times a second, mpv 5), so the bars stop where it was last
 * reported instead of running on.
 */
export const STALL_MS = 1500

/**
 * Follows `media` until the returned function is called. A media element
 * that is waiting for data, or that stopped reporting while playing (see
 * STALL_MS), counts as stopped until it reports again.
 */
export function followMedia(media: ClockMedia) {
  let waiting = false
  let stalled = false
  let lastReport = 0
  let lastTime = Number.NaN
  let watch = 0
  // One timer that looks again when it fires, not one per report.
  const check = () => {
    watch = 0
    if (segment.rate <= 0) return
    const quiet = performance.now() - lastReport
    if (quiet < STALL_MS) {
      watch = window.setTimeout(check, STALL_MS - quiet)
      return
    }
    stalled = true
    publish(
      nextSegment(segment, {
        time: lastTime,
        playing: false,
        rate: media.playbackRate || 1,
        now: performance.now(),
      }),
    )
  }
  const report = (type: string) => {
    if (type === 'waiting') waiting = true
    if (type === 'playing' || type === 'pause' || type === 'seeked')
      waiting = false
    const time = Number.isFinite(media.currentTime) ? media.currentTime : 0
    // Moving again after a stall: the first new position ends it.
    if (stalled && (type !== 'timeupdate' || time !== lastTime)) stalled = false
    lastReport = performance.now()
    lastTime = time
    const playing = !media.paused && !waiting && !stalled && type !== 'ended'
    if (playing && !watch) watch = window.setTimeout(check, STALL_MS)
    publish(
      nextSegment(segment, {
        time,
        playing,
        rate: media.playbackRate || 1,
        now: performance.now(),
        // A seek or a new song: go there at once, even backwards.
        jump:
          type === 'seeked' ||
          type === 'seeking' ||
          type === 'loadstart' ||
          type === 'emptied' ||
          type === 'loadedmetadata',
      }),
    )
  }
  const handlers = EVENTS.map((type) => {
    const fn = () => report(type)
    media.addEventListener(type, fn)
    return [type, fn] as const
  })
  report('loadedmetadata')
  return () => {
    window.clearTimeout(watch)
    for (const [type, fn] of handlers) media.removeEventListener(type, fn)
  }
}
