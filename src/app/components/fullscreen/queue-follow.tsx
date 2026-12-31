import clsx from 'clsx'
import { LocateFixed } from 'lucide-react'
import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { motionReduced } from '@/app/hooks/use-reduced-motion'
import { useTranslation } from '@/i18n'
import { scrolledTo } from '@/utils/scroll-top'

/** This long after the last scroll somebody is still looking around. */
const BROWSE_PAUSE_MS = 2500
/** "Back to playing" glides this many heights of the list at most. */
const GLIDE_HEIGHTS = 0.75
/** Longer than any such glide. */
const GOING_MS = 1500

interface FollowPlaying {
  /** The playing entry and its place. */
  playing: string | undefined
  index: number
  indexOf: (entry: string) => number
  row: number
  scroller: () => HTMLElement | null
  view: () => { top: number; height: number }
  placed: () => void
  /** A row is dragged, or a row's menu is open. */
  busy: boolean
}

/**
 * The queue follows the song (0.8.3: only while somebody looks at it, or at
 * nothing). A song that changes puts the new one at the top, unless the list
 * is being read somewhere else: scrolled away from the song, scrolled just
 * now, a row dragged or its menu open. Then it stays where it is, and
 * <BackToPlaying> offers the way back.
 */
export function useFollowPlaying({
  playing,
  index,
  indexOf,
  row,
  scroller,
  view,
  placed,
  busy,
}: FollowPlaying) {
  const now = useRef({ index, indexOf, busy })
  now.current = { index, indexOf, busy }
  const lastLook = useRef(Number.NEGATIVE_INFINITY)
  /** The list is on its way to the song by itself: where to, and how long
   * that can take at most. */
  const going = useRef<{ to: number; until: number } | null>(null)
  const isGoing = useCallback(
    () => performance.now() < (going.current?.until ?? 0),
    [],
  )
  const chosen = useRef<string | undefined>(undefined)

  /** Is the middle of that row in view? */
  const inSight = useCallback(
    (at: number) => {
      const { top, height } = view()
      const middle = (at + 0.5) * row
      return at >= 0 && middle >= top && middle <= top + height
    },
    [view, row],
  )

  /** Puts the song at the top. */
  const go = useCallback(
    (glide = false) => {
      const el = scroller()
      const at = now.current.index
      if (!el || at < 0) return
      const was = el.scrollTop
      const to = Math.min(at * row, el.scrollHeight - el.clientHeight)
      if (Math.abs(to - was) < 1) return
      going.current = { to, until: performance.now() + GOING_MS }
      lastLook.current = Number.NEGATIVE_INFINITY
      if (!glide || motionReduced()) el.scrollTop = to
      else {
        // The last part of a long way is enough to see where it went.
        const most = el.clientHeight * GLIDE_HEIGHTS
        const from = Math.min(to + most, Math.max(to - most, was))
        if (from !== was) el.scrollTop = from
        el.scrollTo({ top: to, behavior: 'smooth' })
      }
      // Drawn with this change, not a frame later.
      placed()
    },
    [scroller, row, placed],
  )

  // Where the list goes, and who moves it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an empty queue has no list
  useEffect(() => {
    const el = scroller()
    if (!el) return
    const arrived = () => {
      going.current = null
    }
    // Somebody takes the list on its way: it stops there. (Chromium would
    // glide to the end and ignore the wheel until then.)
    const taken = () => {
      if (isGoing()) el.scrollTo({ top: el.scrollTop, behavior: 'instant' })
      arrived()
    }
    const scrolled = () => {
      if (!isGoing()) lastLook.current = performance.now()
      else if (Math.abs(scrolledTo(el) - (going.current?.to ?? 0)) < 1)
        arrived()
    }
    // Its scrollbar isn't in the element that scrolls.
    const area = el.parentElement ?? el
    const options = { passive: true }
    el.addEventListener('scroll', scrolled, options)
    area.addEventListener('wheel', taken, options)
    area.addEventListener('pointerdown', taken, options)
    return () => {
      el.removeEventListener('scroll', scrolled)
      area.removeEventListener('wheel', taken)
      area.removeEventListener('pointerdown', taken)
    }
  }, [scroller, isGoing, Boolean(playing)])

  // Another song (not the queue in another order around it, which would make
  // the list jump after a drag). By its own entry (0.7.5): the same song
  // further down is another row.
  const last = useRef<string | undefined>(undefined)
  useEffect(() => {
    const before = last.current
    last.current = playing
    const picked = chosen.current === playing
    chosen.current = undefined
    if (!playing) return
    // Gone: these are other songs, and there is no place to keep.
    const was = before ? now.current.indexOf(before) : -1
    const reading =
      was >= 0 &&
      // Clicked here: that is where somebody looks.
      !picked &&
      !isGoing() &&
      // Behind a closed panel nobody reads.
      !scroller()?.closest('[inert]') &&
      (now.current.busy ||
        performance.now() - lastLook.current < BROWSE_PAUSE_MS ||
        !inSight(was))
    if (!reading) go()
  }, [playing, go, inSight, isGoing, scroller])

  return {
    go,
    inSight,
    /** This entry is about to play, because somebody asked for it here. */
    choose: useCallback((entry: string | undefined) => {
      chosen.current = entry
    }, []),
  }
}

/**
 * The way back to the song that plays, while it is out of sight. Apart from
 * the list, so that it can come and go without a row being drawn again.
 */
export function BackToPlaying({
  index,
  hidden,
  above,
  inSight,
  scroller,
  onClick,
}: {
  index: number
  hidden: boolean
  /** In the side panel: beside the queue's buttons, where it covers no song. */
  above: boolean
  inSight: (at: number) => boolean
  scroller: () => HTMLElement | null
  /** `keyboard`: pressed with it, so it goes there, too. */
  onClick: (keyboard: boolean) => void
}) {
  const { t } = useTranslation()
  const [away, setAway] = useState(false)
  /** The same, for the scroll: React is told when it changes, not at every
   * step. */
  const was = useRef(false)
  const say = useCallback((now: boolean) => {
    if (now !== was.current) setAway(now)
    was.current = now
  }, [])
  // At every new place of the song, and wherever the list goes.
  useEffect(() => {
    const el = scroller()
    if (!el) return
    const look = () => say(!inSight(index))
    look()
    el.addEventListener('scroll', look, { passive: true })
    const ro = new ResizeObserver(look)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', look)
      ro.disconnect()
    }
  }, [index, inSight, scroller, say])

  if (!away || hidden) return null
  return (
    <button
      type="button"
      data-testid="queue-back"
      onClick={(e: ReactMouseEvent) => {
        say(false)
        onClick(e.detail === 0)
      }}
      className={clsx(
        'cp-follow absolute z-10 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full',
        'text-[13px] font-medium text-white/90 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80',
        above
          ? '-top-9 left-1.5 h-8 bg-white/[0.12] px-3 hover:bg-white/[0.18]'
          : 'bottom-2 left-1/2 h-8 -translate-x-1/2 bg-black/75 px-3.5 ring-1 ring-white/15 hover:bg-black/85',
      )}
    >
      <LocateFixed className="size-3.5" strokeWidth={2} aria-hidden />
      {t('rimelight.queue.back')}
    </button>
  )
}
