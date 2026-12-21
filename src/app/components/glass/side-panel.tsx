import clsx from 'clsx'
import { ListMusic, MicVocal, X } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useReducedMotion } from '@/app/hooks/use-reduced-motion'
import { LyricsTab } from '@/app/components/fullscreen/lyrics'
import { FullscreenSongQueue } from '@/app/components/fullscreen/queue'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import {
  useLyricsState,
  useMainDrawerState,
  useQueueState,
} from '@/store/player.store'
import { usePanelMotion } from './panel-motion'
import { QueueActions } from './queue-actions'

const MemoLyrics = memo(LyricsTab)
const CLOSE_MS = 200
const MemoQueue = memo(FullscreenSongQueue)

/**
 * Right-hand frosted panel with lyrics or the queue, available on every page.
 * Driven by the existing player-bar lyrics/queue buttons.
 */
export function SidePanel() {
  const { t } = useTranslation()
  const { mainDrawerState, closeDrawer } = useMainDrawerState()
  const { lyricsState, setLyricsState } = useLyricsState()
  const { queueState, setQueueState } = useQueueState()
  const open = mainDrawerState && (lyricsState || queueState)
  const openTab: 'lyrics' | 'queue' | null = open
    ? lyricsState
      ? 'lyrics'
      : 'queue'
    : null

  // What the panel shows. While it slides out it keeps showing it, instead
  // of going empty at the first frame of the fade (0.6.8).
  const [shownTab, setShownTab] = useState(openTab)
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (ref.current) ref.current.inert = !openTab
    if (openTab) {
      setShownTab(openTab)
      return
    }
    const panel = ref.current
    if (!panel || !shownTab) return
    // Wait only for this slide. A reopen invalidates both completion paths.
    const slide = panel
      .getAnimations()
      .find(
        (a) =>
          a instanceof CSSTransition && a.transitionProperty === 'transform',
      )
    if (!slide) {
      setShownTab(null)
      return
    }
    let valid = true
    const finish = () => {
      if (valid) setShownTab(null)
    }
    const end = Number(slide.effect?.getComputedTiming().endTime)
    const timer = window.setTimeout(
      finish,
      (Number.isFinite(end) ? end : CLOSE_MS) + 50,
    )
    slide.finished.then(finish, finish)
    return () => {
      valid = false
      window.clearTimeout(timer)
    }
  }, [openTab, shownTab])
  const tabs = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected button changes with openTab
  useLayoutEffect(() => {
    const group = tabs.current
    const marker = pill.current
    const active = group?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!active || !group || !marker) return
    const place = () => {
      marker.style.transform = `translateX(${active.offsetLeft}px) scaleX(${active.offsetWidth / 100})`
    }
    place()
    const observer = new ResizeObserver(place)
    for (const button of group.querySelectorAll('button'))
      observer.observe(button)
    return () => observer.disconnect()
  }, [openTab])
  const tabNow = openTab ?? shownTab
  // Switching Lyrics ↔ Queue while the panel is open fades the new one in,
  // like a page change (0.6.8). Opening the panel doesn't: it fades itself.
  const lastTab = useRef(tabNow)
  const switched = useRef(false)
  if (tabNow !== lastTab.current) {
    switched.current = Boolean(lastTab.current && tabNow)
    lastTab.current = tabNow
  }
  const fadeIn = switched.current
    ? tabNow === 'queue'
      ? 'cp-tab-right'
      : 'cp-tab-left'
    : undefined

  // Liquid Glass (0.7.0): a big, thicker glass panel; what sits on it is
  // fills and text (no glass on glass).
  // Closed, it is out of sight with no lens at all (follow-up 2: a closed
  // panel's lens still ran on every frame), and it slides with transform only,
  // never faded, so the page doesn't show through it half-way.
  const hidden = !tabNow
  const glass = useGlass(ref, { thickness: 'thick', disabled: hidden })
  const liquid = glass !== 'off'

  // Prepared first, then it slides (panel-motion.ts): `shown` follows `open`
  // two frames later when opening, at once when closing.
  const still = useReducedMotion()
  const shown = usePanelMotion((s) => s.shown)
  // 0.7.4: reopened while it is still sliding out with the same tab, the
  // panel is already prepared (its content mounted, in Liquid Glass its lens
  // attached), so it turns around in the frame of the click instead of
  // waiting the two preparation frames of a cold open. A different tab
  // still mounts new content first, so it keeps the preparation frames.
  const exitingTab = useRef<typeof openTab>(null)
  const warmReopen = useRef(false)
  if (!openTab) exitingTab.current = shownTab
  else if (exitingTab.current) {
    warmReopen.current = exitingTab.current === openTab
    exitingTab.current = null
  }
  useLayoutEffect(() => {
    const warm = open && warmReopen.current
    warmReopen.current = false
    if (!open || still || warm) {
      usePanelMotion.setState({ shown: open })
      return
    }
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() =>
        usePanelMotion.setState({ shown: true }),
      )
    })
    return () => cancelAnimationFrame(raf)
  }, [open, still])
  const slidIn = open && shown

  // Keep the live lens until the panel and page have moved apart.
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || glass !== 'full' || !slidIn) return
    const slide = node
      .getAnimations()
      .find(
        (a) =>
          a instanceof CSSTransition && a.transitionProperty === 'transform',
      )
    let active = true
    const finish = () => {
      if (active) node.dataset.settled = ''
    }
    if (slide) slide.finished.then(finish, finish)
    else finish()
    return () => {
      active = false
      delete node.dataset.settled
    }
  }, [slidIn, glass])

  const show = (tab: 'lyrics' | 'queue') => {
    setLyricsState(tab === 'lyrics')
    setQueueState(tab === 'queue')
  }

  const tab = (
    id: 'lyrics' | 'queue',
    label: string,
    Icon: typeof MicVocal,
  ) => {
    const active = id === tabNow
    return (
      <button
        type="button"
        onClick={() => show(id)}
        aria-pressed={active}
        data-testid={`side-panel-${id}`}
        className={clsx(
          'relative inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors',
          liquid &&
            'lg-press outline-none focus-visible:ring-2 focus-visible:ring-white/70',
          active
            ? 'text-white'
            : liquid
              ? 'text-white/70 hover:bg-[--lg-fill-hover] hover:text-white'
              : 'text-white/55 hover:text-white/90',
        )}
      >
        <Icon className="size-4" strokeWidth={1.75} />
        {label}
      </button>
    )
  }

  return (
    <aside
      ref={ref}
      aria-hidden={!open}
      style={{
        transitionDuration: slidIn ? '260ms' : `${CLOSE_MS}ms`,
        transitionTimingFunction: 'var(--cp-settle)',
      }}
      data-shown={slidIn || undefined}
      className={clsx(
        liquid
          ? `${glassClass(glass, 'thick')} lg-gutter lg-side-panel rounded-[28px]`
          : 'glass-panel rounded-[20px]',
        'fixed right-3 z-30 flex w-[--side-panel-width] flex-col',
        'top-[--header-height] bottom-[--player-height]',
        liquid
          ? clsx(
              'transition-transform',
              slidIn
                ? 'translate-x-0'
                : 'pointer-events-none translate-x-[calc(100%+24px)]',
              hidden && 'invisible',
            )
          : clsx(
              'transition-[opacity,transform]',
              slidIn
                ? 'translate-x-0 opacity-100'
                : 'pointer-events-none translate-x-6 opacity-0',
            ),
      )}
    >
      {liquid && (
        <div aria-hidden className="lg-sample">
          <div />
        </div>
      )}
      <div className="flex items-center justify-between p-2.5 pb-1">
        <div
          ref={tabs}
          className={clsx(
            'relative flex items-center gap-0.5 rounded-full p-0.5',
            liquid ? 'bg-white/[0.07]' : 'glass-chip',
          )}
        >
          <span
            ref={pill}
            aria-hidden="true"
            className={clsx(
              'cp-selection pointer-events-none absolute left-0 top-0.5 h-8 w-[100px] origin-left rounded-full',
              liquid ? 'bg-[--lg-fill-active]' : 'bg-white/[0.14]',
            )}
          />
          {tab('lyrics', t('fullscreen.lyrics'), MicVocal)}
          {tab('queue', t('fullscreen.queue'), ListMusic)}
        </div>
        <button
          type="button"
          onClick={closeDrawer}
          aria-label={t('rimelight.close')}
          className={clsx(
            'flex size-8 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white',
            liquid &&
              'lg-press outline-none focus-visible:ring-2 focus-visible:ring-white/70',
          )}
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 px-2 pb-2">
        {tabNow === 'lyrics' && (
          <div key="lyrics" className={clsx('h-full px-2', fadeIn)}>
            <MemoLyrics compact />
          </div>
        )}
        {tabNow === 'queue' && (
          <div key="queue" className={clsx('flex h-full flex-col', fadeIn)}>
            <QueueActions />
            <div className="min-h-0 flex-1">
              <MemoQueue />
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
