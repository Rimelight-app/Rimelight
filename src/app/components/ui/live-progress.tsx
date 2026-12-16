import { memo, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { playbackClock } from '@/service/playback-clock'
import { progressKeyframes } from '@/service/playback-clock-rules'

/**
 * The progress bars' moving parts (0.7.1): the fill and the thumb glide at
 * the screen's refresh rate, on the compositor (one Web Animation per part
 * to the end of the song, restarted only when the playback clock changes:
 * seek, pause, play, rate, song change, a correction). Until 0.7.0 the bar
 * moved in whole-second jumps.
 *
 * They are drawn over the Radix slider, which still does dragging, the hover
 * time tooltip and the accessible value; its own fill and thumb are shown
 * only while dragging (the bar then follows the pointer, as before).
 */

type Variant = 'default' | 'secondary'

/** Moves `ref`'s element with the clock: `frame(fraction)` → transform. */
function useClockMotion(
  ref: React.RefObject<HTMLElement>,
  duration: number,
  frame: (fraction: number) => string,
) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let anim: Animation | null = null
    const apply = () => {
      const k = progressKeyframes(
        playbackClock.segment(),
        duration,
        performance.now(),
      )
      anim?.cancel()
      anim = null
      if (!k) {
        el.style.transform = frame(0)
        return
      }
      el.style.transform = frame(k.frames[0][1])
      if (k.ms <= 0) return
      anim = el.animate(
        k.frames.map(([offset, f]) => ({ offset, transform: frame(f) })),
        { duration: k.ms, easing: 'linear', fill: 'forwards' },
      )
    }
    apply()
    const off = playbackClock.subscribe(apply)
    return () => {
      off()
      anim?.cancel()
    }
  }, [ref, duration, frame])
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
        'pointer-events-none absolute inset-y-0 left-0 w-full select-none transition-[border-radius]',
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
  useClockMotion(ref, duration, thumbFrame)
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
        className="absolute inset-0 flex items-center"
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
