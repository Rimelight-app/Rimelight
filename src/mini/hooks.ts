import { type RefObject, useEffect, useRef, useState } from 'react'
import { lineAt } from '@/app/components/fullscreen/lrc'
import {
  IDLE,
  type SeekEvent,
  type SeekState,
  seekKey,
  seekStep,
} from '@/app/hooks/use-seek-rules'
import { playbackClock } from '@/service/playback-clock'
import { positionAt, timeToReach } from '@/service/playback-clock-rules'
import type { MiniState } from '../../electron/preload/mini-types'
import { send, usePage } from './state'

/**
 * Calls `tick(position)` now, whenever the clock changes, and at the next
 * moment that `next` names. One timer, and none while the song stands still.
 */
function useClock(
  tick: (seconds: number) => void,
  next: (seconds: number) => number | undefined,
  /** What `next` goes by: with another one it looks again. */
  by?: unknown,
) {
  const now = useRef({ tick, next })
  now.current = { tick, next }
  // biome-ignore lint/correctness/useExhaustiveDependencies: `by` is what next() reads
  useEffect(() => {
    let timer = 0
    const update = () => {
      window.clearTimeout(timer)
      const seg = playbackClock.segment()
      const at = performance.now()
      const seconds = positionAt(seg, at)
      now.current.tick(seconds)
      const to = now.current.next(seconds)
      if (to === undefined) return
      const wait = timeToReach(seg, to, at) - at
      // A moment later than the moment itself: never one tick too early.
      if (Number.isFinite(wait))
        timer = window.setTimeout(update, Math.max(1, wait + 1))
    }
    // Timers are held back while the window can't be seen.
    const seen = () => {
      if (document.visibilityState === 'visible') update()
    }
    update()
    const off = playbackClock.subscribe(update)
    document.addEventListener('visibilitychange', seen)
    return () => {
      off()
      document.removeEventListener('visibilitychange', seen)
      window.clearTimeout(timer)
    }
  }, [by])
}

/** The whole second of the song, for the times beside the line. */
export function useSecond(duration: number) {
  const [second, setSecond] = useState(0)
  useClock(
    (s) => setSecond(Math.floor(Math.min(s, duration || s))),
    (s) => (duration && s >= duration ? undefined : Math.floor(s) + 1),
    duration,
  )
  return second
}

/** The index of the line that is being sung; -1 before the first. */
export function useLine(lines: NonNullable<MiniState['lyrics']>) {
  const [line, setLine] = useState(() =>
    lineAt(lines, playbackClock.now() * 1000),
  )
  useClock(
    (s) => setLine(lineAt(lines, s * 1000)),
    (s) => {
      const next = lines[lineAt(lines, s * 1000) + 1]
      return next && next.time / 1000
    },
    lines,
  )
  return line
}

/** The song it is about, as one entry of the queue. */
const playing = () => usePage.getState().state?.song?.id ?? ''

/** A key held down moves the preview; the engine follows this much later. */
const KEY_PAUSE_MS = 250

/** Seeking with the app's rules (use-seek-rules.ts), on a plain slider. */
export function useSeeking(duration: number, seekable: boolean) {
  const [preview, setPreview] = useState<number | null>(null)
  const state = useRef<SeekState>(IDLE)
  const timer = useRef(0)
  const unwatch = useRef(() => {})
  const song = usePage((s) => s.state?.song?.id)

  const step = (e: SeekEvent) => {
    const { state: next, commit } = seekStep(state.current, e, duration)
    state.current = next
    setPreview(next.phase === 'active' ? next.value : null)
    if (next.phase !== 'active') window.clearTimeout(timer.current)
    // Not while it is only cancelled: the button is still down.
    if (next.phase === 'idle') unwatch.current()
    if (commit !== undefined) send({ do: 'seek', seconds: commit })
    // It shows the new place at once; the main window says the same soon.
    if (commit !== undefined)
      playbackClock.jump(commit, playbackClock.segment().rate > 0)
  }
  const latest = useRef(step)
  latest.current = step

  /**
   * The button can come up anywhere, also outside of the window. Listened for
   * from the press itself: an effect comes later than the end of a quick
   * click or a tap on the touchpad.
   */
  const watch = () => {
    unwatch.current()
    const up = () => latest.current({ type: 'release', token: playing() })
    const cancel = () => latest.current({ type: 'cancel' })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    unwatch.current = () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }
  }
  useEffect(() => () => unwatch.current(), [])

  // Another song, or the window loses the keyboard: nothing was decided.
  // biome-ignore lint/correctness/useExhaustiveDependencies: for every song
  useEffect(() => {
    const cancel = () => {
      if (state.current.phase !== 'idle') latest.current({ type: 'cancel' })
    }
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [song])

  return {
    preview,
    bind: {
      onPointerDown: (e: React.PointerEvent) => {
        if (!seekable || e.button !== 0) return
        step({ type: 'press', token: playing() })
        watch()
      },
      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
        step({ type: 'move', value: Number(e.currentTarget.value) }),
      onKeyDown: (e: React.KeyboardEvent) => {
        // With a modifier it is a shortcut (previous, next, volume).
        if (!seekable || e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === 'Escape' && state.current.phase !== 'idle') {
          e.preventDefault()
          step({ type: 'cancel' })
          return
        }
        const s = state.current
        const from =
          s.phase === 'active' && s.value !== null
            ? s.value
            : playbackClock.now()
        const value = seekKey(e.key, from, duration, e.shiftKey)
        if (value === null) return
        e.preventDefault()
        step({ type: 'key', token: playing(), value })
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(
          () => latest.current({ type: 'release', token: playing() }),
          KEY_PAUSE_MS,
        )
      },
    },
  }
}

const onControl = (target: EventTarget | null) =>
  target instanceof Element && target.closest('button, input, [data-handle]')

/** From here on a press is a move of the window. */
const MOVED_PX = 3

/**
 * The whole surface moves the window (window.ts has the reason). The page
 * only says when; the place comes from the pointer.
 */
export function useWindowDrag(ref: RefObject<HTMLElement | null>) {
  const own = usePage((s) => s.abilities.ownDrag)
  useEffect(() => {
    const node = ref.current
    if (!node || !own) return
    let from: { x: number; y: number } | null = null
    let moving = false
    let last = { x: 0, y: 0 }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || onControl(e.target)) return
      from = { x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!from) return
      last = { x: e.screenX, y: e.screenY }
      if (moving) {
        send({ window: 'dragging' })
        return
      }
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < MOVED_PX) return
      moving = true
      node.setPointerCapture(e.pointerId)
      send({ window: 'drag', ...from })
    }
    const up = (e: PointerEvent) => {
      last = { x: e.screenX, y: e.screenY }
      end()
    }
    // A cancelled one doesn't say where: the last place counts.
    const end = () => {
      if (moving) send({ window: 'dropped', ...last })
      from = null
      moving = false
    }
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', end)
    return () => {
      end()
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', end)
    }
  }, [ref, own])
}

/** A touchpad sends many small steps: together they count as one notch. */
const NOTCH = 40
const WHEEL_PAUSE_MS = 250

/** The wheel, in the steps of the player bar. */
export function useWheel(onStep: (up: boolean) => void) {
  const step = useRef(onStep)
  step.current = onStep
  useEffect(() => {
    let sum = 0
    let last = 0
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!e.deltaY || e.ctrlKey) return
      const y = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY
      if (e.timeStamp - last > WHEEL_PAUSE_MS || sum * y < 0) sum = 0
      last = e.timeStamp
      sum += y
      if (Math.abs(sum) < NOTCH) return
      sum = 0
      step.current(y < 0)
    }
    window.addEventListener('wheel', wheel, { passive: false })
    return () => window.removeEventListener('wheel', wheel)
  }, [])
}
