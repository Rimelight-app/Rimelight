import {
  Check,
  CircleAlert,
  ListEnd,
  ListStart,
  ListX,
  MonitorSmartphone,
  WifiOff,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { useGlassNode } from '@/app/components/liquid/use-glass'
import { times } from '@/design/tokens'
import i18n, { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { serverName, useConnectionStore } from '@/service/connection'
import {
  closeLeftBehind,
  continueOffer,
  dismissOffer,
  pauseHere,
} from '@/service/handoff'
import { ageText } from '@/service/queue-handoff'
import { dismissUndo, undoRemove, useQueueUndo } from '@/service/queue-undo'
import { useHandoffStore } from '@/store/handoff.store'
import { usePlayerFullscreen } from '@/store/player.store'
import { COVER_SIZE } from '@/utils/cover-size'

type Pill =
  | { id: number; kind: 'next' | 'last'; count: number }
  | {
      id: number
      kind: 'error' | 'offline' | 'done'
      text: string
      ms: number
    }

const ICONS = {
  next: ListStart,
  last: ListEnd,
  offline: WifiOff,
  done: Check,
  error: CircleAlert,
}

/** Long enough to be seen; a message to be read takes longer. */
const VISIBLE_MS = 1800

const usePillStore = create<{ pill: Pill | null }>()(() => ({ pill: null }))

let seq = 0

/** Confirms Play next / Add to queue with a short pill above the player bar. */
export function showQueuePill(kind: 'next' | 'last', count: number) {
  if (count < 1) return
  usePillStore.setState({ pill: { id: ++seq, kind, count } })
}

/** Songs are in this playlist now. */
export function showAddedPill(playlist: string) {
  const text = i18n.t('rimelight.playlistEdit.added', { playlist })
  usePillStore.setState({
    pill: { id: ++seq, kind: 'done', text, ms: VISIBLE_MS },
  })
}

/** Continue, and say so when it didn't work (the offer stays). */
export async function continueWithMessage() {
  const ok = await continueOffer().catch(() => false)
  if (!ok && useHandoffStore.getState().offer) {
    showMessagePill(i18n.t('rimelight.handoff.continueFailed'), {
      kind: 'error',
    })
  }
  return ok
}

/** A short message above the player bar (a song that couldn't play, …). */
export function showMessagePill(
  text: string,
  { kind, ms = 4000 }: { kind: 'error' | 'offline'; ms?: number },
) {
  usePillStore.setState({ pill: { id: ++seq, kind, text, ms } })
}

/**
 * The pills' surface: frosted in Glass; in Liquid Glass (follow-up 3) the
 * player bar's clear glass (bending rim, rainbow edge, light dark tint).
 */
function usePillGlass(): [(node: HTMLElement | null) => void, string] {
  const [ref, glass] = useGlassNode({ thickness: 'bar', variant: 'clear' })
  return [ref, glass ? `${glass} lg-pill relative` : 'glass-chip glass-blur']
}

/**
 * The pills above the player bar. The short ones also show over the fullscreen
 * player (0.8.2; until then its queue removed a song without a visible Undo).
 * Those that stay until something happens belong to the page and go with it.
 */
export function QueuePill() {
  const { t } = useTranslation()
  const pill = usePillStore((s) => s.pill)
  const [shown, setShown] = useState<Pill | null>(null)
  const [visible, setVisible] = useState(false)
  const [glassRef, surface] = usePillGlass()
  const { isFullscreen } = usePlayerFullscreen()

  useEffect(() => {
    if (!pill) return
    setVisible(false)
    setShown(pill)
    // Next frame, so a new pill animates in even if one is showing.
    const raf = requestAnimationFrame(() => setVisible(true))
    const visibleMs = 'ms' in pill ? pill.ms : VISIBLE_MS
    const hide = window.setTimeout(() => setVisible(false), visibleMs)
    const clear = window.setTimeout(() => {
      setShown(null)
      usePillStore.setState({ pill: null })
    }, visibleMs + times.pill)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(hide)
      window.clearTimeout(clear)
    }
  }, [pill])

  const Icon = shown ? ICONS[shown.kind] : CircleAlert

  return createPortal(
    <div
      // Over the fullscreen player (40) and its travelling cover (45), under
      // menus and dialogs (50).
      className="pointer-events-none fixed inset-x-0 bottom-[104px] z-[46] flex cursor-default select-none flex-col items-center gap-2"
      aria-live="polite"
    >
      {shown && (
        <div
          key={shown.id}
          ref={glassRef}
          data-testid={'text' in shown ? 'message-pill' : 'queue-pill'}
          data-kind={shown.kind}
          className={cn(
            surface,
            'flex max-w-[min(800px,calc(100vw-32px))] items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-white/90',
            'transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none',
            visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
          )}
        >
          <Icon className="size-4 shrink-0 text-white/70" strokeWidth={2} />
          <span className="min-w-0 truncate">
            {'text' in shown
              ? shown.text
              : t(`rimelight.queuePill.${shown.kind}`, { count: shown.count })}
          </span>
        </div>
      )}
      <UndoPill />
      <div
        className={cn(
          // Empty it takes no room, or the others stand higher.
          'flex flex-col items-center gap-2 empty:hidden transition-[opacity,visibility] duration-200 motion-reduce:transition-none',
          isFullscreen && 'invisible opacity-0',
        )}
      >
        <OfflinePill />
        <HandoffPill />
      </div>
    </div>,
    document.body,
  )
}

const pillButton =
  'h-7 shrink-0 rounded-full bg-white/90 px-3 text-[12px] font-semibold text-ink transition-colors hover:bg-white disabled:opacity-60'
const closeButton =
  'flex size-7 shrink-0 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white'

/** "5 min ago" and so on; re-rendered every 30 s while it shows. */
function useAge(changed: string | undefined) {
  const { t, i18n } = useTranslation()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!changed) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [changed])
  if (!changed) return ''
  const age = ageText(changed, now)
  const k = 'rimelight.handoff.age'
  switch (age.unit) {
    case 'justNow':
      return t(`${k}.justNow`)
    case 'minutes':
      return t(`${k}.minutes`, { count: age.count })
    case 'hours':
      return t(`${k}.hours`, { count: age.count })
    case 'yesterday':
      return t(`${k}.yesterday`)
    case 'date':
      return new Date(age.changed).toLocaleDateString(i18n.language)
  }
}

/**
 * "Continue on other devices": the Continue offer, or "Continued on
 * <device>". Stays until acted on (no auto-hide).
 */
function HandoffPill() {
  const { t } = useTranslation()
  const current = useHandoffStore((s) => s.offer)
  const left = useHandoffStore((s) => s.leftBehind)
  const [busy, setBusy] = useState(false)
  const age = useAge(
    current && current.offer.kind !== 'playing'
      ? current.offer.changed
      : undefined,
  )
  const k = 'rimelight.handoff'
  const [glassRef, surface] = usePillGlass()

  if (!current && !left) return null

  const chip = cn(
    surface,
    'pointer-events-auto flex max-w-[min(640px,calc(100vw-32px))] items-center gap-3 rounded-full py-1.5 pl-1.5 pr-1.5 text-[13px] font-medium text-white/90',
  )

  if (current) {
    const { offer } = current
    const playing = offer.kind === 'playing'
    const lead = {
      playing: `${k}.playingOn`,
      paused: `${k}.pausedOn`,
      saved: `${k}.savedBy`,
    }[offer.kind]
    // The song Continue starts (offer.song), never another one.
    const parts = [
      t(lead, { device: offer.device }),
      offer.song.title,
      ...(playing ? [] : [age]),
    ]
    return (
      <div
        ref={glassRef}
        data-testid="handoff-pill"
        data-kind={offer.kind}
        className={chip}
      >
        <img
          src={getSimpleCoverArtUrl(
            offer.song.coverArt,
            'song',
            COVER_SIZE.row,
          )}
          alt=""
          className="size-8 shrink-0 rounded-full object-cover"
        />
        <span className="min-w-0 truncate">{parts.join(' · ')}</span>
        <button
          type="button"
          data-testid="handoff-continue"
          disabled={busy}
          className={pillButton}
          onClick={async () => {
            setBusy(true)
            await continueWithMessage()
            setBusy(false)
          }}
        >
          {t(playing ? `${k}.continueHere` : `${k}.continue`)}
        </button>
        <button
          type="button"
          data-testid="handoff-dismiss"
          aria-label={t(`${k}.dismiss`)}
          className={closeButton}
          onClick={dismissOffer}
        >
          <X className="size-4" />
        </button>
      </div>
    )
  }

  if (!left) return null
  return (
    <div ref={glassRef} data-testid="handoff-left-behind" className={chip}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10">
        <MonitorSmartphone className="size-4 text-white/70" strokeWidth={2} />
      </span>
      <span className="min-w-0 truncate">
        {t(`${k}.continuedOn`, { device: left.device })}
      </span>
      <button
        type="button"
        data-testid="handoff-pause-here"
        className={pillButton}
        onClick={pauseHere}
      >
        {t(`${k}.pauseHere`)}
      </button>
      <button
        type="button"
        aria-label={t(`${k}.dismiss`)}
        className={closeButton}
        onClick={closeLeftBehind}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/** How long Undo is offered, not counting while it is pointed at or focused. */
const UNDO_MS = 8000

/**
 * "Removed from queue" with Undo (0.7.5, service/queue-undo.ts). Said once
 * (the container is a polite live region) and never takes the focus. The
 * time stops while the pointer or the keyboard is on it.
 */
function UndoPill() {
  const { t } = useTranslation()
  const offer = useQueueUndo((s) => s.offer)
  const [held, setHeld] = useState(false)
  const [glassRef, surface] = usePillGlass()
  const id = offer?.id

  // biome-ignore lint/correctness/useExhaustiveDependencies: a newer removal starts its own time
  useEffect(() => setHeld(false), [id])
  useEffect(() => {
    if (id === undefined || held) return
    const timer = window.setTimeout(dismissUndo, UNDO_MS)
    return () => window.clearTimeout(timer)
  }, [id, held])

  if (!offer) return null
  const { title } = offer.removed.entry
  return (
    <div
      key={offer.id}
      ref={glassRef}
      data-testid="undo-pill"
      className={cn(
        surface,
        'cp-undo pointer-events-auto flex max-w-[min(520px,calc(100vw-32px))] items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5 text-[13px] font-medium text-white/90',
      )}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        dismissUndo()
      }}
    >
      <ListX className="size-4 shrink-0 text-white/70" strokeWidth={2} />
      <span className="shrink-0">{t('rimelight.queue.removed')}</span>
      <span className="min-w-0 truncate text-white/60" title={title}>
        {title}
      </span>
      <button
        type="button"
        data-testid="undo-remove"
        className={cn(pillButton, 'ml-1')}
        onClick={() => undoRemove()}
      >
        {t('rimelight.queue.undo')}
      </button>
      <button
        type="button"
        data-testid="undo-dismiss"
        aria-label={t('rimelight.handoff.dismiss')}
        className={closeButton}
        onClick={dismissUndo}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/**
 * While the server doesn't answer: "Can't reach <server>. Retrying…" after
 * a start without it, "Can't reach <server>" when a song couldn't load.
 */
function OfflinePill() {
  const { t } = useTranslation()
  const unreachable = useConnectionStore((s) => s.unreachable)
  const [glassRef, surface] = usePillGlass()
  if (!unreachable) return null
  return (
    <div
      ref={glassRef}
      data-testid="offline-pill"
      className={cn(
        surface,
        'flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-white/90',
      )}
    >
      <WifiOff className="size-4 text-white/70" strokeWidth={2} />
      <span>
        {t(
          unreachable.reason === 'startup'
            ? 'rimelight.playbackErrors.retrying'
            : 'rimelight.playbackErrors.serverUnreachable',
          { server: serverName() },
        )}
      </span>
    </div>
  )
}
