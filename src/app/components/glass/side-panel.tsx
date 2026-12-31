import clsx from 'clsx'
import { ListMusic, MicVocal, X } from 'lucide-react'
import { memo, useLayoutEffect, useRef } from 'react'
import { LyricsTab } from '@/app/components/fullscreen/lyrics'
import { FullscreenSongQueue } from '@/app/components/fullscreen/queue'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import { useReducedMotion } from '@/app/hooks/use-reduced-motion'
import { useTranslation } from '@/i18n'
import {
  useLyricsState,
  useMainDrawerState,
  useQueueState,
} from '@/store/player.store'
import {
  CLOSE_MS,
  OPEN_MS,
  panelEvent,
  panelReady,
  slideTransitions,
  usePanelMotion,
  whenSlideEnds,
} from './panel-motion'
import type { PanelTab } from './panel-motion-rules'
import { QueueActions } from './queue-actions'

const MemoLyrics = memo(LyricsTab)
const MemoQueue = memo(FullscreenSongQueue)
// Its buttons and their tooltips have nothing to do with the slide (0.7.5).
const MemoQueueActions = memo(QueueActions)

/**
 * Right-hand frosted panel with lyrics or the queue, available on every page.
 * Driven by the existing player-bar lyrics/queue buttons.
 */
export function SidePanel() {
  const { t } = useTranslation()
  const { mainDrawerState, closeDrawer, showPanel } = useMainDrawerState()
  const { lyricsState } = useLyricsState()
  const { queueState } = useQueueState()
  const open = mainDrawerState && (lyricsState || queueState)
  const openTab: PanelTab | null = open
    ? lyricsState
      ? 'lyrics'
      : 'queue'
    : null

  // What the panel is doing (panel-motion-rules.ts, 0.7.5). Until 0.7.4 this
  // was worked out from refs read and written while rendering, which a
  // discarded render could leave wrong. Now every step is decided from the
  // last committed state, and a late callback of an earlier slide is ignored.
  // While the panel slides out it keeps showing its tab, instead of going
  // empty at the first frame of the fade (0.6.8).
  const still = useReducedMotion()
  const { phase, tab: tabNow, switched, generation, shown } = usePanelMotion()
  const ref = useRef<HTMLElement>(null)
  const invoker = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const focused = document.activeElement as HTMLElement | null
    const inside = Boolean(focused && panel.contains(focused))
    if (openTab) {
      // Where the keyboard was when the panel was asked for.
      if (!inside && focused && focused !== document.body)
        invoker.current = focused
    } else if (inside) {
      // Closing with the focus in the panel: back to where it came from (or
      // the tab's own button). Focus anywhere else stays where it is.
      const back = [
        invoker.current,
        document.querySelector<HTMLElement>(
          `[data-testid=player-${usePanelMotion.getState().tab}-button]`,
        ),
      ].find((el) => el?.isConnected && !el.closest('[inert]'))
      if (back) back.focus({ preventScroll: true })
      else focused?.blur()
    }
    // Sliding out or closed: nothing in it can be reached, by the pointer
    // either. (No pointer-events for that: every element in the panel would
    // inherit the change, in the very frame the slide begins.)
    panel.inert = !openTab
    // Right after this commit, still before anything is drawn: the page's
    // lists follow at once (page-glide.ts), which React can't do in here.
    queueMicrotask(() => {
      panelEvent({ type: 'request', tab: openTab, still })
      // Reduced motion, also when it is turned on half-way through a slide:
      // the panel and the page go straight to where they were going.
      if (still) for (const a of slideTransitions(panel).all) a.finish()
    })
  }, [openTab, still])

  // Opening: the slide starts with the first frame that has everything in it
  // (panel-motion.ts). Until 0.7.4 it always waited for two.
  useLayoutEffect(() => {
    if (phase !== 'preparing') return
    const go = () => panelEvent({ type: 'ready', generation })
    let raf = requestAnimationFrame(() => {
      if (panelReady(ref.current)) go()
      else raf = requestAnimationFrame(go)
    })
    return () => cancelAnimationFrame(raf)
  }, [phase, generation])

  // The slide's end: the panel and everything on the page in place.
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel || (phase !== 'opening' && phase !== 'closing')) return
    return whenSlideEnds(panel, phase === 'opening' ? OPEN_MS : CLOSE_MS, () =>
      panelEvent({ type: 'finished', generation }),
    )
  }, [phase, generation])

  const tabs = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected button changes with the tab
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
  }, [tabNow])
  // Switching Lyrics ↔ Queue while the panel is open fades the new one in,
  // like a page change (0.6.8). Opening the panel doesn't: it fades itself.
  const fadeIn = switched
    ? tabNow === 'queue'
      ? 'cp-tab-right'
      : 'cp-tab-left'
    : undefined

  // Liquid Glass (0.7.0): a big, thicker glass panel; what sits on it is
  // fills and text (no glass on glass).
  // Closed, it is out of sight with no lens at all (follow-up 2: a closed
  // panel's lens still ran on every frame), and it slides with transform only,
  // never faded, so the page doesn't show through it half-way.
  const hidden = phase === 'closed'
  const glass = useGlass(ref, { thickness: 'thick', disabled: hidden })
  const liquid = glass !== 'off'

  const slidIn = open && shown

  const tab = (id: PanelTab, label: string, Icon: typeof MicVocal) => {
    const active = id === tabNow
    return (
      <button
        type="button"
        onClick={() => showPanel(id)}
        aria-pressed={active}
        data-testid={`side-panel-${id}`}
        className={clsx(
          'relative inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium',
          // Not on the way in or out: a colour that changes keeps the whole
          // page awake during the slide (0.8.0).
          phase === 'open' && 'transition-colors',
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
        transitionDuration: `${slidIn ? OPEN_MS : CLOSE_MS}ms`,
        transitionTimingFunction: 'var(--ease-settle)',
      }}
      data-shown={slidIn || undefined}
      // The live lens stays until the panel and the page have moved apart;
      // then the still sample of the gutter takes over (liquid.css).
      data-settled={
        open && phase === 'open' && glass === 'full' ? '' : undefined
      }
      onKeyDown={(e) => {
        // Escape closes the panel the keyboard is in, one level only: a menu,
        // a drag or a field that used the key has already said so.
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        closeDrawer()
      }}
      className={clsx(
        liquid
          ? `${glassClass(glass, 'thick')} lg-gutter lg-side-panel rounded-[28px]`
          : 'glass-panel rounded-[20px]',
        'fixed right-3 z-30 flex w-[--side-panel-width] flex-col',
        'top-[--header-height] bottom-[--player-height]',
        liquid
          ? clsx(
              'transition-transform',
              slidIn ? 'translate-x-0' : 'translate-x-[calc(100%+24px)]',
              hidden && 'invisible',
            )
          : clsx(
              'transition-[opacity,transform]',
              slidIn ? 'translate-x-0 opacity-100' : 'translate-x-6 opacity-0',
            ),
      )}
    >
      {liquid && (
        <div aria-hidden className="lg-sample">
          <div className="lg-sample-view" />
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
          <div
            key="queue"
            className={clsx(
              'flex h-full flex-col',
              // The field for a playlist's name needs the whole row.
              '[&:has(>form)_.cp-follow]:hidden',
              fadeIn,
            )}
          >
            <MemoQueueActions />
            <div className="min-h-0 flex-1">
              <MemoQueue compact />
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
