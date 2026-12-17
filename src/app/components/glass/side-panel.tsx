import clsx from 'clsx'
import { ListMusic, MicVocal, X } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
/** The panel's slide (duration-300 below). */
const CLOSE_MS = 300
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
  useEffect(() => {
    if (openTab) {
      setShownTab(openTab)
      return
    }
    const timer = window.setTimeout(() => setShownTab(null), CLOSE_MS + 50)
    return () => window.clearTimeout(timer)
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
  const fadeIn = switched.current ? 'cp-page-in' : undefined

  // Liquid Glass (0.7.0): a big, thicker glass panel; what sits on it is
  // fills and text (no glass on glass).
  // Closed, it is out of sight with no lens at all (follow-up 2: a closed
  // panel's lens still ran on every frame), and it slides with transform only,
  // never faded, so the page doesn't show through it half-way.
  const ref = useRef<HTMLElement>(null)
  const [gone, setGone] = useState(!open)
  useEffect(() => {
    if (open) {
      setGone(false)
      return
    }
    const timer = window.setTimeout(() => setGone(true), CLOSE_MS + 20)
    return () => window.clearTimeout(timer)
  }, [open])
  const hidden = gone && !open
  const glass = useGlass(ref, { thickness: 'thick', disabled: hidden })
  const liquid = glass !== 'off'

  // Prepared first, then it slides (panel-motion.ts): `shown` follows `open`
  // two frames later when opening, at once when closing.
  const shown = usePanelMotion((s) => s.shown)
  useEffect(() => {
    if (!open) {
      usePanelMotion.setState({ shown: false })
      return
    }
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() =>
        usePanelMotion.setState({ shown: true }),
      )
    })
    return () => cancelAnimationFrame(raf)
  }, [open])
  const slidIn = open && shown

  const show = (tab: 'lyrics' | 'queue') => {
    setLyricsState(tab === 'lyrics')
    setQueueState(tab === 'queue')
  }

  const tab = (
    id: 'lyrics' | 'queue',
    label: string,
    Icon: typeof MicVocal,
  ) => {
    const active = id === 'lyrics' ? lyricsState : queueState
    return (
      <button
        type="button"
        onClick={() => show(id)}
        aria-pressed={active}
        data-testid={`side-panel-${id}`}
        className={clsx(
          'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors',
          liquid &&
            'lg-press outline-none focus-visible:ring-2 focus-visible:ring-white/70',
          active
            ? liquid
              ? 'bg-[--lg-fill-active] text-white'
              : 'bg-white/[0.14] text-white'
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
      data-shown={slidIn || undefined}
      className={clsx(
        liquid
          ? `${glassClass(glass, 'thick')} lg-side-panel rounded-[28px]`
          : 'glass-panel rounded-[20px]',
        'fixed right-3 z-30 flex w-[--side-panel-width] flex-col',
        'top-[--header-height] bottom-[--player-height]',
        liquid
          ? clsx(
              'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              slidIn
                ? 'translate-x-0'
                : 'pointer-events-none translate-x-[calc(100%+24px)]',
              hidden && 'invisible',
            )
          : clsx(
              'transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              slidIn
                ? 'translate-x-0 opacity-100'
                : 'pointer-events-none translate-x-6 opacity-0',
            ),
      )}
    >
      <div className="flex items-center justify-between p-2.5 pb-1">
        <div
          className={clsx(
            'flex items-center gap-0.5 rounded-full p-0.5',
            liquid ? 'bg-white/[0.07]' : 'glass-chip',
          )}
        >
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
