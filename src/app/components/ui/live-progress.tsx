import { memo, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { playbackClock } from '@/service/playback-clock'
import {
  pixelAt,
  pixelSpeed,
  pixelSteps,
  progressKeyframes,
} from '@/service/playback-clock-rules'

/**
 * The progress bars' moving parts (0.7.1): the fill and the thumb go with the
 * playback clock by themselves, from one change of it (seek, pause, play,
 * rate, song change, a correction) to the next. Until 0.7.0 the bar moved in
 * whole-second jumps.
 *
 * They are drawn over the Radix slider, which still does dragging, the hover
 * time tooltip and the accessible value; its own fill and thumb are shown
 * only while dragging (the bar then follows the pointer, as before).
 */

type Variant = 'default' | 'secondary'

/** Up to this many pixels per second a timer moves the bar. */
const TIMER_PX_PER_S = 8

/**
 * Moves `ref`'s element with the clock: `frame(fraction)` → transform.
 *
 * The motion advances in whole device pixels, so a frame is produced only when
 * the bar really moves: a sub-pixel glide would re-draw the bar, and in Liquid
 * Glass the whole bent glass under it, every frame for no visible change.
 *
 * On a normal song that is a few times per second, and a timer does it
 * (0.8.0). An animation with a step per pixel looks the same, but as long as
 * one runs the compositor wakes up for every frame of the screen, 60 or 200
 * times a second, to find that nothing has moved: half of all that the app did
 * while it played. Short songs, whose bar runs, still get the animation.
 */
function useClockMotion(
  ref: React.RefObject<HTMLElement | null>,
  duration: number,
  frame: (fraction: number) => string,
  /** Not while it can't be seen. */
  active = true,
) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !active) return
    let anim: Animation | null = null
    let timer = 0
    let width = 0
    const apply = () => {
      const now = performance.now()
      const k = progressKeyframes(playbackClock.segment(), duration, now)
      window.clearTimeout(timer)
      anim?.cancel()
      anim = null
      if (!k) {
        el.style.transform = frame(0)
        return
      }
      el.style.transform = frame(k.frames[0][1])
      if (k.ms <= 0 || !width) return
      const px = width
      if (pixelSpeed(k, px) <= TIMER_PX_PER_S) {
        const move = () => {
          const { fraction, next } = pixelAt(k, px, performance.now() - now)
          el.style.transform = frame(fraction)
          if (next !== null) timer = window.setTimeout(move, next)
        }
        move()
        return
      }
      anim = el.animate(
        k.frames.map(([offset, f], i) => {
          const next = k.frames[i + 1]
          const steps = next ? pixelSteps(f, next[1], px) : 0
          return {
            offset,
            transform: frame(f),
            easing: steps >= 1 ? `steps(${steps}, jump-end)` : 'linear',
          }
        }),
        { duration: k.ms, easing: 'linear', fill: 'forwards' },
      )
      // Anchored to now, not to the next frame: when frames are held back
      // (window minimized or hidden) a new animation would otherwise start
      // only when they come back, from where the song was when it was made.
      anim.startTime = now
    }
    // Its width in device pixels: also changes when the window moves to a
    // screen with another scale.
    const ro = new ResizeObserver(([entry]) => {
      const w =
        entry.devicePixelContentBoxSize?.[0]?.inlineSize ??
        Math.round(entry.contentRect.width * (window.devicePixelRatio || 1))
      if (w === width) return
      width = w
      apply()
    })
    try {
      ro.observe(el, { box: 'device-pixel-content-box' })
    } catch {
      ro.observe(el)
    }
    // Timers are held back while the window can't be seen.
    const seen = () => {
      if (document.visibilityState === 'visible') apply()
    }
    document.addEventListener('visibilitychange', seen)
    const off = playbackClock.subscribe(apply)
    return () => {
      off()
      document.removeEventListener('visibilitychange', seen)
      ro.disconnect()
      window.clearTimeout(timer)
      anim?.cancel()
    }
  }, [ref, duration, frame, active])
}

const fillFrame = (f: number) => `translateX(${((f - 1) * 100).toFixed(4)}%)`
const thumbFrame = (f: number) => `translateX(${(f * 100).toFixed(4)}%)`

/**
 * The fill, inside the slider's track: a full-width bar slid left, so its
 * rounded right end is where playback is and the track's own rounding
 * shapes the left end (as the Radix range looked).
 */
export const LiveFill = memo(function LiveFill({
  duration,
  variant,
  hidden,
  square,
}: {
  duration: number
  variant: Variant
  /** While dragging. */
  hidden: boolean
  /** The range's square end while the pointer is over the bar. */
  square?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useClockMotion(ref, duration, fillFrame)
  return (
    <span
      ref={ref}
      aria-hidden
      data-testid="live-progress-fill"
      className={cn(
        // A layer of its own: moving it paints nothing.
        'pointer-events-none absolute inset-y-0 left-0 w-full select-none transition-[border-radius] will-change-transform',
        variant === 'default' && 'bg-primary',
        variant === 'secondary' && 'bg-secondary-foreground',
        square ? 'rounded-none' : 'rounded',
        hidden && 'invisible',
      )}
      style={{ transform: fillFrame(0) }}
    />
  )
})

/** Radix keeps the thumb inside the track: its centre runs from half a
 * thumb in at the start to half a thumb in at the end. */
const THUMB = 12

/** The thumb, over the slider: shown while the pointer is over the bar. */
export const LiveThumb = memo(function LiveThumb({
  duration,
  variant,
  hidden,
  visible,
  thumbClassName,
}: {
  duration: number
  variant: Variant
  hidden: boolean
  visible: boolean
  thumbClassName?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useClockMotion(ref, duration, thumbFrame, visible)
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-y-0 select-none',
        hidden && 'invisible',
      )}
      style={{ left: THUMB / 2, right: THUMB / 2 }}
    >
      <span
        ref={ref}
        className="absolute inset-0 flex items-center will-change-transform"
        style={{ transform: thumbFrame(0) }}
      >
        <span
          data-testid="live-progress-thumb"
          className={cn(
            'block h-3 w-3 select-none rounded-full',
            'border-2 transition-[background-color,opacity]',
            'transform-gpu',
            visible ? 'opacity-100' : 'opacity-0',
            variant === 'default' && 'bg-foreground border-foreground',
            variant === 'secondary' &&
              'bg-secondary-foreground border-secondary-foreground',
            thumbClassName,
          )}
          style={{ marginLeft: -THUMB / 2 }}
        />
      </span>
    </span>
  )
})
