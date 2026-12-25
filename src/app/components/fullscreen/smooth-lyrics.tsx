import clsx from 'clsx'
import { LocateFixed } from 'lucide-react'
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
import { times } from '@/design/tokens'
import { useTranslation } from '@/i18n'
import { playbackClock } from '@/service/playback-clock'
import { positionAt, timeToReach } from '@/service/playback-clock-rules'
import { lyricTravelMs, parseLrc } from './lrc'

/** How long after the last scroll the lyrics follow the song again. */
const BROWSE_PAUSE_MS = 2500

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
 * bright; the rest are scaled down and dimmed by distance.
 *
 * Wheel and trackpad scrolling let you look around (0.7.5: without being
 * pulled back at every new line). After a short pause it eases back once if
 * the current line is still in view; if you have gone further, it stays where
 * you are reading and offers "Follow lyrics".
 */
export function SmoothLyrics({
  lrc,
  onSeek,
  lang,
  sizeClass,
  compact = false,
}: SmoothLyricsProps) {
  const { t } = useTranslation()
  const lines = useMemo(() => parseLrc(lrc), [lrc])
  const [active, setActive] = useState(-1)
  const [travel, setTravel] = useState(0)
  const [emphasis, setEmphasis] = useState(0)
  const [offset, setOffset] = useState(0)
  /** Where the column is held while the listener looks around, or null. */
  const [held, setHeld] = useState<number | null>(null)
  /** The current line is out of sight: offer the way back. */
  const [away, setAway] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([])
  const pause = useRef<number>(undefined)
  const column = useRef<HTMLDivElement>(null)
  const heldRef = useRef(held)
  heldRef.current = held
  const lastWheel = useRef(0)
  // A stable seek for the memoized lines; always calls the latest onSeek.
  const seekRef = useRef(onSeek)
  seekRef.current = onSeek
  const seek = useCallback((ms: number) => {
    seekRef.current(ms)
    follow.current()
  }, [])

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
        // A jump (a seek, a click on a line) is where the listener wants to
        // be: follow again from there.
        if (!adjacent && last !== -2) follow.current(0)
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

  const anchorOf = useCallback(
    (box: HTMLElement, line: HTMLElement) =>
      box.clientHeight * (compact ? 0.4 : 0.42) -
      (line.offsetTop + line.offsetHeight / 2),
    [compact],
  )
  /** Never past the first or the last line. */
  const clampHeld = useCallback(
    (y: number) => {
      const box = boxRef.current
      const first = lineRefs.current[0]
      const last = lineRefs.current[lines.length - 1]
      if (!box || !first || !last) return y
      return Math.min(anchorOf(box, first), Math.max(anchorOf(box, last), y))
    },
    [anchorOf, lines],
  )
  /** The current line would be on screen with the column at `y`. */
  const inView = useCallback(
    (y: number) => {
      const box = boxRef.current
      const el = lineRefs.current[Math.max(0, active)]
      if (!box || !el) return true
      const middle = y + el.offsetTop + el.offsetHeight / 2
      return middle > 0 && middle < box.clientHeight
    },
    [active],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: new lyrics may wrap differently at the same line index
  const recenter = useCallback(() => {
    const box = boxRef.current
    const el = lineRefs.current[Math.max(0, active)]
    if (!box || !el) return
    setOffset(anchorOf(box, el))
    setHeld((y) => (y === null ? y : clampHeld(y)))
  }, [active, anchorOf, clampHeld, lines])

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

  /** Back to the current line, in one motion from where the column is. */
  const follow = useRef<(ms?: number) => void>(() => {})
  follow.current = (ms = times.lyricsFollow) => {
    window.clearTimeout(pause.current)
    if (heldRef.current === null) return
    if (ms) setTravel(ms)
    setHeld(null)
    setAway(false)
  }

  // Looking around: the current line moves on (and may leave the view or
  // come back into it), the page stays. Quiet for a while with the line in
  // view: follow again, once.
  const settle = useCallback(() => {
    window.clearTimeout(pause.current)
    const y = heldRef.current
    if (y === null) return
    const seen = inView(y)
    setAway(!seen)
    if (!seen) return
    const left = lastWheel.current + BROWSE_PAUSE_MS - performance.now()
    pause.current = window.setTimeout(() => follow.current(), Math.max(0, left))
  }, [inView])
  // biome-ignore lint/correctness/useExhaustiveDependencies: checked again at every new line and new place
  useEffect(settle, [settle, held])
  // biome-ignore lint/correctness/useExhaustiveDependencies: other lyrics start at their own line
  useLayoutEffect(() => {
    setHeld(null)
    setAway(false)
  }, [lines])
  useEffect(() => () => window.clearTimeout(pause.current), [])

  const [glide, setGlide] = useState(0)
  const onWheel = (e: React.WheelEvent) => {
    const px = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
    if (!px) return
    lastWheel.current = performance.now()
    // From where the column is drawn now: it may be gliding to a line, or
    // back to the current one, and that ends here.
    const from =
      heldRef.current ??
      (column.current
        ? new DOMMatrix(getComputedStyle(column.current).transform).m42
        : offset)
    const to = clampHeld(from - px)
    heldRef.current = to
    // A wheel's notch glides; a touchpad's small steps are the motion.
    setGlide(Math.abs(px) < 40 ? 0 : times.lyricsWheel)
    setHeld(to)
  }

  if (!lines.length) return null

  return (
    <div className="relative h-full w-full">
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
          ref={column}
          data-testid="lyrics-column"
          data-held={held === null ? undefined : ''}
          className="absolute inset-x-2 top-0 will-change-transform"
          style={{
            transform: `translate3d(0, ${held ?? offset}px, 0)`,
            transition: `transform ${held === null ? travel : glide}ms var(--ease-settle)`,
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
      {/* In the strip where the lines have already faded out. */}
      {away && (
        <button
          type="button"
          data-testid="lyrics-follow"
          onClick={() => follow.current()}
          className="cp-follow absolute bottom-1 left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/45 px-3.5 text-[13px] font-medium text-white/90 ring-1 ring-white/15 transition-colors hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <LocateFixed className="size-3.5" strokeWidth={2} aria-hidden />
          {t('rimelight.lyrics.follow')}
        </button>
      )}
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
              transitionTimingFunction: 'var(--ease-settle)',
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
