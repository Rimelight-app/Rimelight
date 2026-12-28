import {
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from '@/i18n'
import { jumpClock } from '@/service/playback-clock'
import { usePlayerStore } from '@/store/player.store'
import {
  IDLE,
  type SeekEvent,
  type SeekState,
  seekKey,
  seekStep,
} from './use-seek-rules'

/** What is playing, as one entry of one queue. */
function playingToken() {
  const { songlist } = usePlayerStore.getState()
  const i = songlist.currentSongIndex
  const entry = songlist.currentList[i]
  return `${i}|${entry?.queueKey ?? entry?.id ?? 'none'}`
}

/** A key held down moves the preview; the engine follows this much later. */
const KEY_PAUSE_MS = 250

/**
 * Seeking for the player bar and the fullscreen player (0.7.5; the rules:
 * use-seek-rules.ts). Until 0.7.4 both the slider's commit and the fallbacks
 * for a commit that didn't come (radix-ui/primitives#1760) seeked, so one
 * click could seek twice. The gesture now ends in one place.
 */
export function useSeek(element: () => { currentTime: number } | null) {
  const duration = usePlayerStore((s) => s.playerState.currentDuration)
  const [preview, setPreview] = useState<number | null>(null)
  const state = useRef<SeekState>(IDLE)
  const elementRef = useRef(element)
  elementRef.current = element
  const durationRef = useRef(duration)
  durationRef.current = duration
  const keyTimer = useRef(0)
  const stopWatching = useRef<(() => void) | null>(null)

  const send = useCallback((e: SeekEvent) => {
    const { state: next, commit } = seekStep(
      state.current,
      e,
      durationRef.current,
    )
    state.current = next
    setPreview(next.phase === 'active' ? next.value : null)
    if (next.phase !== 'active') window.clearTimeout(keyTimer.current)
    // Not while it is only cancelled: the button is still down, and until it
    // comes up the keys on the bar would do nothing (0.8.1).
    if (next.phase === 'idle') {
      stopWatching.current?.()
      stopWatching.current = null
    }
    if (commit === undefined) return
    const el = elementRef.current()
    if (el) el.currentTime = commit
    usePlayerStore.getState().actions.setProgress(commit)
    // The bar shows the new place at once (the engine confirms it later).
    jumpClock(commit)
  }, [])

  /** While a gesture runs: everything that ends it other than a release. */
  const watch = useCallback(() => {
    if (stopWatching.current) return
    const token = playingToken()
    const { isFullscreen } = usePlayerStore.getState().fullscreen
    const cancel = () => send({ type: 'cancel' })
    const up = () => send({ type: 'release', token: playingToken() })
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // This Escape is the gesture's: it doesn't also close what is around.
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
    const off = usePlayerStore.subscribe((s) => {
      if (
        playingToken() !== token ||
        s.fullscreen.isFullscreen !== isFullscreen
      )
        cancel()
    })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', key, true)
    stopWatching.current = () => {
      off()
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', key, true)
    }
  }, [send])

  // The bar is going: nothing was decided.
  useEffect(() => () => send({ type: 'cancel' }), [send])

  const seekable = Number.isFinite(duration) && duration > 0
  return {
    /** Where the bar would go, while a gesture runs; else null. */
    preview,
    seekable,
    bind: {
      onPointerDown: (e: PointerEvent) => {
        if (!seekable || e.button !== 0) return
        // The one before may have ended where nobody saw it.
        stopWatching.current?.()
        stopWatching.current = null
        send({ type: 'press', token: playingToken() })
        watch()
      },
      onValueChange: ([value]: number[]) => send({ type: 'move', value }),
      onKeyDown: (e: KeyboardEvent) => {
        // With a modifier it is a shortcut (previous, next, volume).
        if (!seekable || e.ctrlKey || e.metaKey || e.altKey) return
        const s = state.current
        const from =
          s.phase === 'active' && s.value !== null
            ? s.value
            : usePlayerStore.getState().playerProgress.progress
        const value = seekKey(e.key, from, duration, e.shiftKey)
        if (value === null) return
        e.preventDefault()
        e.stopPropagation()
        send({ type: 'key', token: playingToken(), value })
        watch()
        window.clearTimeout(keyTimer.current)
        keyTimer.current = window.setTimeout(
          () => send({ type: 'release', token: playingToken() }),
          KEY_PAUSE_MS,
        )
      },
    },
  }
}

/** "1 minute 5 seconds of 3 minutes", for screen readers. */
export function useSpokenTime() {
  const { t } = useTranslation()
  const words = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds || 0))
    const parts = [
      ['hours', Math.floor(s / 3600)],
      ['minutes', Math.floor((s % 3600) / 60)],
      ['seconds', s % 60],
    ].filter(([, n], i, all) => n || (i === 2 && all.every(([, m]) => !m)))
    return parts
      .map(([unit, count]) =>
        t(`rimelight.seek.${unit}`, { count: Number(count) }),
      )
      .join(' ')
  }
  return (elapsed: number, total: number) =>
    Number.isFinite(total) && total > 0
      ? t('rimelight.seek.value', {
          elapsed: words(elapsed),
          total: words(total),
        })
      : t('rimelight.seek.live')
}
