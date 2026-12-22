/**
 * One seek gesture on a progress bar (0.7.5), without React or the player
 * (tools/dev-rig/seek-unit.mjs). The bar shows the preview while playback
 * goes on; the engine hears of it once, when the gesture ends well.
 *
 * `token` names what was playing when it began (this entry of the queue, in
 * this playback session). A gesture whose song has gone never seeks the next
 * one. After a cancel, the rest of the same press does nothing.
 */
export type SeekState =
  | { phase: 'idle' }
  | {
      phase: 'active'
      token: string
      value: number | null
      by: 'pointer' | 'key'
    }
  /** Cancelled while the button is still down: waits for it to come up. */
  | { phase: 'spent' }

export type SeekEvent =
  | { type: 'press'; token: string }
  | { type: 'move'; value: number }
  | { type: 'key'; token: string; value: number }
  | { type: 'release'; token: string }
  | { type: 'cancel' }

export const IDLE: SeekState = { phase: 'idle' }

export const clampSeek = (value: number, duration: number) =>
  Math.min(
    Math.max(0, Number.isFinite(value) ? value : 0),
    Math.max(0, duration),
  )

/** The next state, and the position to seek to when the gesture is over. */
export function seekStep(
  s: SeekState,
  e: SeekEvent,
  duration: number,
): { state: SeekState; commit?: number } {
  switch (e.type) {
    case 'press':
      return {
        state: { phase: 'active', token: e.token, value: null, by: 'pointer' },
      }
    case 'key':
      if (s.phase === 'spent' || (s.phase === 'active' && s.by === 'pointer'))
        return { state: s }
      return {
        state: {
          phase: 'active',
          token: e.token,
          value: clampSeek(e.value, duration),
          by: 'key',
        },
      }
    case 'move':
      return s.phase === 'active' && s.by === 'pointer'
        ? { state: { ...s, value: clampSeek(e.value, duration) } }
        : { state: s }
    case 'cancel':
      return {
        state:
          s.phase === 'active' && s.by === 'pointer'
            ? { phase: 'spent' }
            : IDLE,
      }
    case 'release':
      if (s.phase === 'active' && s.value !== null && s.token === e.token)
        return { state: IDLE, commit: s.value }
      return { state: IDLE }
  }
}

/** Seconds for a key on the focused bar, or null when it isn't its key. */
export function seekKey(
  key: string,
  from: number,
  duration: number,
  shift: boolean,
) {
  const small = shift ? 30 : 5
  const to = {
    ArrowLeft: from - small,
    ArrowDown: from - small,
    ArrowRight: from + small,
    ArrowUp: from + small,
    PageDown: from - 30,
    PageUp: from + 30,
    Home: 0,
    // Not the very end: that would be a skip to the next song.
    End: duration - 1,
  }[key]
  return to === undefined ? null : clampSeek(to, Math.max(0, duration - 1))
}
