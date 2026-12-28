/**
 * A server that takes the question and never answers, or goes silent in the
 * middle of a song: an <audio> element waits for it for ever and says
 * nothing (until 0.8.0 the player bar said "playing" at 0:00). Here somebody
 * looks at the clock, only while the element waits; every piece that arrives
 * starts it again, so a slow connection is no silent one.
 */

/** mpv has the same limit (electron/main/core/mpv/engine.ts). */
const SILENCE_MS = 20_000

/** What it needs of the element (html-song-player.ts). */
type Waits = EventTarget & {
  readonly paused: boolean
  readonly ended: boolean
  readonly readyState: number
  readonly error: unknown
}

export function watchSilence(element: Waits, onSilent: () => void) {
  let timer: number | undefined
  let last = 0
  const waits = () =>
    !element.paused &&
    !element.ended &&
    !element.error &&
    element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
  const look = () => {
    timer = undefined
    if (!waits()) return
    const left = last + SILENCE_MS - performance.now()
    if (left > 0) timer = window.setTimeout(look, left)
    else onSilent()
  }
  const sign = () => {
    last = performance.now()
    timer ??= window.setTimeout(look, SILENCE_MS)
  }
  const still = () => {
    window.clearTimeout(timer)
    timer = undefined
  }
  const on = ['play', 'loadstart', 'loadedmetadata', 'waiting', 'seeking']
  const off = ['playing', 'pause', 'error', 'ended']
  /** A piece of the song arrived. */
  const piece = () => {
    last = performance.now()
  }
  for (const name of on) element.addEventListener(name, sign)
  for (const name of off) element.addEventListener(name, still)
  element.addEventListener('progress', piece)
  return () => {
    still()
    for (const name of on) element.removeEventListener(name, sign)
    for (const name of off) element.removeEventListener(name, still)
    element.removeEventListener('progress', piece)
  }
}
