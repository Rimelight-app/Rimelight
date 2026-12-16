import {
  type ClockSegment,
  nextSegment,
  positionAt,
  STOPPED,
} from './playback-clock-rules'

/**
 * The app's playback clock (0.7.1): one for the playing song, shared by the
 * progress bars (player bar, fullscreen, mini player) and the synced lyrics.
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

/** A seek from a progress bar: the bars show the new place at once. */
export function jumpClock(time: number) {
  const s = playbackClock.segment()
  playbackClock.jump(time, s.rate > 0, s.rate > 0 ? s.rate : 1)
}

/** What the media elements have in common (HTMLAudioElement and mpv's). */
export interface ClockMedia extends EventTarget {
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
 * Follows `media` until the returned function is called. A media element
 * that is waiting for data counts as stopped until it plays again.
 */
export function followMedia(media: ClockMedia) {
  let waiting = false
  const report = (type: string) => {
    if (type === 'waiting') waiting = true
    if (type === 'playing' || type === 'pause' || type === 'seeked')
      waiting = false
    const time = Number.isFinite(media.currentTime) ? media.currentTime : 0
    publish(
      nextSegment(segment, {
        time,
        playing: !media.paused && !waiting && type !== 'ended',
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
    for (const [type, fn] of handlers) media.removeEventListener(type, fn)
  }
}
