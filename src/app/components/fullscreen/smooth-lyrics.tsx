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
import { watchMotion } from '@/app/hooks/use-reduced-motion'
import { useWindowHidden } from '@/app/hooks/use-window-hidden'
import { times } from '@/design/tokens'
import { useTranslation } from '@/i18n'
import { followClock } from '@/service/playback-clock'
import { usePlayerStore } from '@/store/player.store'
import { lightWords } from './line-words'
import { type LrcLine, lineAt, lyricTravelMs, parseLrc } from './lrc'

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
  // No words where nobody sees them: in a hidden window, and in the panel
  // while the fullscreen player lies over it.
  const hasWords = useMemo(() => lines.some((l) => l.words), [lines])
  const hidden = useWindowHidden()
  const behind = usePlayerStore((s) => compact && s.fullscreen.isFullscreen)
  const covered = hasWords && (hidden || behind)
  const [active, setActive] = useState(-1)
  /** The line that was the current one before: its words go out with it. */
  const [left, setLeft] = useState(-1)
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
    return followClock((ms, seg) => {
      const idx = lineAt(lines, ms)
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
        setLeft(last)
        last = idx
        setActive(idx)
      }
      return lines[idx + 1]?.time
    })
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
            left={left}
            covered={covered}
            steady={hasWords}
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
 * In lyrics with word times each line around the current one is on a layer of
 * its own all the time (0.8.3). Otherwise a line that begins or ends to grow
 * comes to one and leaves it, the lines below change theirs with it, and hop by
 * up to a pixel in the middle of their glide. As many as a tall screen shows.
 */
const STEADY_LINES = 16

/** How strong a line is, so many lines away from the current one. */
const strengthAt = (distance: number) => Math.max(0.18, 0.42 - distance * 0.05)

/**
 * The lines themselves (0.7.4). Kept apart from the column's offset, so
 * wheel browsing (which moves only the column) re-renders no paragraph and
 * re-attaches no line ref; only a line change, new lyrics or a new size
 * render them again.
 */
const LyricLines = memo(function LyricLines({
  lines,
  active,
  left,
  covered,
  steady,
  compact,
  lang,
  emphasis,
  onSeek,
  lineRefs,
}: {
  lines: LrcLine[]
  active: number
  left: number
  covered: boolean
  steady: boolean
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
        const asWords = line.words && !covered && (isActive || i === left)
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
              // As words it is their colour that comes up (line-words.ts).
              isActive && asWords
                ? 'transition-transform'
                : 'transition-[transform,opacity]',
              'motion-reduce:transition-none',
              'text-white',
            )}
            style={{
              transitionTimingFunction: 'var(--ease-settle)',
              transitionDuration: `${emphasis}ms`,
              transform: `scale(${isActive ? 1 : compact ? 0.9 : 0.82})`,
              // Only transform + opacity change: both stay on the compositor.
              opacity: isActive ? 1 : strengthAt(distance),
              willChange:
                steady && distance <= STEADY_LINES ? 'opacity' : undefined,
            }}
          >
            {asWords ? (
              <LineWords
                line={line}
                until={lines[i + 1]?.time ?? Number.POSITIVE_INFINITY}
                sung={!isActive}
                fade={emphasis}
                from={strengthAt(left < 0 ? i + 1 : Math.abs(i - left))}
              />
            ) : (
              line.text || '♪'
            )}
          </p>
        )
      })}
    </>
  )
})

/**
 * The current line with word times (0.8.2): the words that were sung are
 * bright, the others dimmer. Plain spans, because the line has to break where
 * it breaks as text. The clock writes on them directly, so React draws once
 * for a line, not for every word; line-words.ts says how they light up.
 *
 * `sung`: the line has just been left (a seek, or the next singer came in
 * early). The words that were still dim go up while the line goes down
 * (`fade` ms), instead of flashing.
 */
const LineWords = memo(function LineWords({
  line,
  until,
  sung,
  fade,
  from,
}: {
  line: LrcLine
  /** When the next line begins (ms). */
  until: number
  sung: boolean
  fade: number
  /** How strong the line was before it became the current one. */
  from: number
}) {
  const box = useRef<HTMLSpanElement>(null)
  const now = useRef({ fade, from })
  now.current = { fade, from }

  useLayoutEffect(() => {
    const el = box.current
    if (!el?.parentElement) return
    const lights = lightWords(el, line.words ?? [], until)
    const offMotion = watchMotion(lights.settle)
    if (sung) {
      lights.leave(now.current.fade)
      return offMotion
    }
    const offClock = followClock((ms, { rate }) => {
      // Another line is the current one by now: this one is about to go.
      if (ms < line.time || ms >= until) return
      return lights.at(ms, rate)
    })
    lights.comeWith(el.parentElement, now.current.from)
    return () => {
      offClock()
      offMotion()
    }
  }, [line, until, sung])

  return (
    <span ref={box}>
      {line.words?.map((w, i) => (
        <span key={i} className="cp-lyrics-word">
          {w.text}
        </span>
      ))}
    </span>
  )
})
