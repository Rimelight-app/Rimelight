import clsx from 'clsx'
import {
  MutableRefObject,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { playbackClock } from '@/service/playback-clock'
import { positionAt, timeToReach } from '@/service/playback-clock-rules'
import { lyricTravelMs, parseLrc } from './lrc'

interface SmoothLyricsProps {
  lrc: string
  onSeek: (ms: number) => void
  lang?: string
  sizeClass: string
  compact?: boolean
}

/**
 * Synced lyrics that glide: the whole list moves with one GPU transform and
 * eases into place on each line change. The current line is full size and
 * bright; the rest are scaled down and dimmed by distance. Wheel/trackpad
 * scrolling lets you look around; it eases back to the current line after a
 * short pause.
 */
export function SmoothLyrics({
  lrc,
  onSeek,
  lang,
  sizeClass,
  compact = false,
}: SmoothLyricsProps) {
  const lines = useMemo(() => parseLrc(lrc), [lrc])
  const [active, setActive] = useState(-1)
  const [travel, setTravel] = useState(0)
  const [emphasis, setEmphasis] = useState(0)
  const [offset, setOffset] = useState(0)
  const [manual, setManual] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([])
  const manualTimer = useRef<number>()
  // A stable seek for the memoized lines; always calls the latest onSeek.
  const seekRef = useRef(onSeek)
  seekRef.current = onSeek
  const seek = useCallback((ms: number) => seekRef.current(ms), [])

  // Follow playback (0.7.1): the line is worked out from the playback clock,
  // and one timer is set for when the next line starts (set again whenever
  // the clock changes: seek, pause, play, a correction). Until 0.7.0 this
  // polled every 100 ms against a time up to 200 ms old, so lines changed up
  // to ~0.3 s late and unevenly. Re-renders only when the line changes.
  useEffect(() => {
    let last = -2
    let timer = 0
    const lineAt = (ms: number) => {
      let lo = 0
      let hi = lines.length - 1
      let idx = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (lines[mid].time <= ms) {
          idx = mid
          lo = mid + 1
        } else hi = mid - 1
      }
      return idx
    }
    const update = () => {
      window.clearTimeout(timer)
      const seg = playbackClock.segment()
      const now = performance.now()
      const idx = lineAt(positionAt(seg, now) * 1000)
      if (idx !== last) {
        const gap = lines[idx + 1]?.time - lines[idx]?.time
        // The last line at a shared timestamp wins. Crossing such a group
        // is still a normal advance, not a seek through several verses.
        const adjacent =
          last >= 0 && idx > last && lines[last + 1]?.time === lines[idx]?.time
        const move = adjacent ? lyricTravelMs(gap, seg.rate) : 0
        setTravel(move)
        setEmphasis(adjacent ? Math.min(320, move) : 120)
        last = idx
        setActive(idx)
      }
      const next = lines[idx + 1]
      if (!next) return
      const at = timeToReach(seg, next.time / 1000, now)
      if (Number.isFinite(at))
        timer = window.setTimeout(update, Math.max(0, at - now))
    }
    // Back from the background: timers there may have been held back.
    const onVisible = () => {
      if (document.visibilityState === 'visible') update()
    }
    update()
    const off = playbackClock.subscribe(update)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(timer)
    }
  }, [lines])

  // biome-ignore lint/correctness/useExhaustiveDependencies: new lyrics may wrap differently at the same line index
  const recenter = useCallback(() => {
    const box = boxRef.current
    const el = lineRefs.current[Math.max(0, active)]
    if (!box || !el) return
    const anchor = box.clientHeight * (compact ? 0.4 : 0.42)
    setOffset(anchor - (el.offsetTop + el.offsetHeight / 2))
  }, [active, compact, lines])

  useLayoutEffect(() => {
    recenter()
  }, [recenter])

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const ro = new ResizeObserver(recenter)
    ro.observe(box)
    if (box.firstElementChild) ro.observe(box.firstElementChild)
    return () => ro.disconnect()
  }, [recenter])

  // A new line ends manual browsing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on line change
  useEffect(() => {
    window.clearTimeout(manualTimer.current)
    setManual(0)
  }, [active, lines])

  useEffect(() => () => window.clearTimeout(manualTimer.current), [])

  const onWheel = (e: React.WheelEvent) => {
    setManual((m) => m - e.deltaY)
    window.clearTimeout(manualTimer.current)
    manualTimer.current = window.setTimeout(() => {
      setTravel(320)
      setManual(0)
    }, 2500)
  }

  if (!lines.length) return null

  return (
    <div
      ref={boxRef}
      onWheel={onWheel}
      className={clsx(
        'relative h-full w-full overflow-hidden px-2 maskImage-big-player-lyrics',
        'select-none text-left font-bold tracking-tight',
        sizeClass,
      )}
    >
      <div
        className="absolute inset-x-2 top-0 will-change-transform"
        style={{
          transform: `translate3d(0, ${offset + manual}px, 0)`,
          transition: `transform ${manual ? 140 : travel}ms var(--cp-settle)`,
        }}
      >
        <LyricLines
          lines={lines}
          active={active}
          compact={compact}
          lang={lang}
          emphasis={emphasis}
          onSeek={seek}
          lineRefs={lineRefs}
        />
        <div className="h-[50vh]" aria-hidden />
      </div>
    </div>
  )
}

/**
 * The lines themselves (0.7.4). Kept apart from the column's offset, so
 * wheel browsing (which moves only the column) re-renders no paragraph and
 * re-attaches no line ref; only a line change, new lyrics or a new size
 * render them again.
 */
const LyricLines = memo(function LyricLines({
  lines,
  active,
  compact,
  lang,
  emphasis,
  onSeek,
  lineRefs,
}: {
  lines: ReturnType<typeof parseLrc>
  active: number
  compact: boolean
  lang?: string
  emphasis: number
  onSeek: (ms: number) => void
  lineRefs: MutableRefObject<(HTMLParagraphElement | null)[]>
}) {
  return (
    <>
      {lines.map((line, i) => {
        const distance = active < 0 ? i + 1 : Math.abs(i - active)
        const isActive = i === active
        return (
          <p
            key={`${line.time}-${i}`}
            ref={(el) => {
              lineRefs.current[i] = el
            }}
            lang={lang}
            onClick={() => onSeek(line.time)}
            className={clsx(
              'origin-left cursor-pointer',
              compact ? 'py-2.5' : 'py-4',
              'transition-[transform,opacity]',
              'motion-reduce:transition-none',
              'text-white',
            )}
            style={{
              transitionTimingFunction: 'var(--cp-settle)',
              transitionDuration: `${emphasis}ms`,
              transform: `scale(${isActive ? 1 : compact ? 0.9 : 0.82})`,
              // Only transform + opacity change: both stay on the compositor.
              opacity: isActive ? 1 : Math.max(0.18, 0.42 - distance * 0.05),
            }}
          >
            {line.text || '♪'}
          </p>
        )
      })}
    </>
  )
})
