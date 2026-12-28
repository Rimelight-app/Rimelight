import clsx from 'clsx'
import {
  AudioLines,
  ExternalLink,
  Heart,
  Pin,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { MarqueeTitle } from '@/app/components/fullscreen/marquee-title'
import { PlayPauseIcon } from '@/app/components/icons/play-pause-icon'
import { attachLens } from '@/app/components/liquid/attach-lens'
import type { GlassThickness } from '@/app/components/liquid/lens'
import { Button } from '@/app/components/ui/button'
import { LiveFill } from '@/app/components/ui/live-progress'
import { plainBackdrop, washOf } from '@/design/tokens'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { playbackClock } from '@/service/playback-clock'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import type {
  MiniCommand,
  MiniNextSong,
  MiniState,
} from '../../electron/preload/mini-types'
import {
  useLine,
  useSecond,
  useSeeking,
  useWheel,
  useWindowDrag,
} from './hooks'
import { send, usePage } from './state'
import { type Layer, useCover } from './use-cover'

/**
 * The mini player's page (0.8.1). Which of the four layouts shows, and what
 * is in it, is decided by mini.css alone (container queries): everything is
 * always here, so nothing can lag behind while the window is resized.
 */

/** As long as it waits for its first frame before it is shown. */
const FRAME_MS = 40

/** Until the main window has said something. */
const NOTHING: MiniState = {
  song: null,
  playing: false,
  duration: 0,
  clock: { at: 0, from: 0, rate: 0, adjust: 0, adjustMs: 0 },
  canSeek: false,
  liked: false,
  shuffle: false,
  canShuffle: false,
  repeat: 0,
  hasPrev: false,
  hasNext: false,
  volume: 100,
  volumeFixed: false,
  lyrics: null,
  next: [],
  look: { theme: 'glass', backdrop: 'normal', reduceEffects: false },
  settings: {
    keepOnTop: true,
    minimizeMain: true,
    lyrics: true,
    nextSongs: true,
    wheelVolume: true,
    snap: true,
    allWorkspaces: true,
  },
}

export function Mini() {
  const { t } = useTranslation()
  const known = usePage((s) => s.state)
  const abilities = usePage((s) => s.abilities)
  const state = known ?? NOTHING
  const { song, look, settings, lyrics, next } = state
  const layers = useCover()
  const root = useRef<HTMLDivElement>(null)
  useWindowDrag(root)
  useLook(look)
  const { said, say } = useSaid(state)
  useKeys(state, say)
  useWheel((up) => {
    if (!settings.wheelVolume || !song) return
    say('volume')
    if (!state.volumeFixed) send({ do: 'volume', up })
  })

  // Drawn with its first cover: the window can be shown.
  const there = known !== null && layers.length > 0
  useEffect(() => {
    if (!there) return
    let said = false
    const ready = () => {
      if (!said) send({ window: 'ready' })
      said = true
    }
    const frame = requestAnimationFrame(ready)
    // A window that isn't on the screen yet may get one frame a second only.
    const timer = window.setTimeout(ready, FRAME_MS)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [there])

  const liquid = look.theme === 'liquid-glass'
  const bends = liquid && !look.reduceEffects

  return (
    <div
      ref={root}
      className={clsx(
        'mini text-foreground',
        lyrics && 'mini-has-lyrics',
        next.length > 0 && 'mini-has-next',
        !abilities.ownDrag && 'mini-desk-drag',
      )}
      style={
        {
          '--mini-next': next.length,
          '--mini-round': `${abilities.corners}px`,
          // Never an empty player for one frame when the window comes.
          visibility: there ? undefined : 'hidden',
        } as CSSProperties
      }
      // Anywhere on the cover, which is the whole window in one layout.
      onDoubleClick={(e) => {
        const under = document.elementsFromPoint(e.clientX, e.clientY)
        if (under[0]?.closest('button, input, [data-handle]')) return
        if (under.some((el) => el.closest('.mini-art'))) send({ do: 'back' })
      }}
      data-testid="mini-player"
    >
      <Background layers={layers} look={look} />
      <Glass
        className="mini-pane"
        on={bends}
        liquid={liquid}
        thickness="thin"
      />
      <div className="mini-shade" />

      <main className="mini-parts">
        <div className="mini-art bg-white/[0.06]">
          {layers.map((layer) =>
            layer.url ? (
              <img
                key={layer.id}
                src={layer.url}
                alt=""
                draggable={false}
                className="mini-in"
                data-testid="mini-cover"
              />
            ) : (
              <span
                key={layer.id}
                className="mini-in mini-no-cover text-white/50"
              >
                <AudioLines />
              </span>
            ),
          )}
        </div>

        <div className="mini-text">
          <div className="mini-title">
            {song ? (
              <MarqueeTitle
                gap="mini-title-gap"
                key={`${song.id} ${state.liked === null}`}
              >
                <span data-testid="mini-title">{song.title}</span>
              </MarqueeTitle>
            ) : (
              <span>{t('player.noSongPlaying')}</span>
            )}
          </div>
          <div
            className="mini-artist text-foreground/70"
            data-testid="mini-artist"
          >
            {song?.artist}
          </div>
          {song && (
            <Times duration={state.duration} className="text-foreground/70" />
          )}
          {lyrics && <LyricsLine key={song?.id} lines={lyrics} />}
        </div>

        <div className="mini-controls">
          <div className="mini-box">
            <Glass
              className="mini-capsule"
              on={bends}
              liquid={liquid}
              thickness="bar"
            />
            <Controls state={state} />
          </div>
        </div>

        {next.length > 0 && <NextSongs songs={next} />}
      </main>

      <Line state={state} />
      <WindowButtons
        onTop={settings.keepOnTop && abilities.onTop}
        canStay={abilities.onTop}
      />
      <output
        className="mini-said"
        data-shown={said !== null}
        aria-live="polite"
      >
        {said}
      </output>
      {abilities.ownResize && <Handles />}
    </div>
  )
}

/** The theme's classes, as theme-observer.tsx sets them in the app. */
function useLook(look: MiniState['look']) {
  useLayoutEffect(() => {
    const { classList } = document.documentElement
    const liquid = look.theme === 'liquid-glass'
    classList.add('glass', 'dark')
    classList.toggle('liquid-glass', liquid)
    classList.toggle('lg-full', liquid && !look.reduceEffects)
    classList.toggle('lg-frosted', liquid && look.reduceEffects)
    classList.toggle('reduce-effects', look.reduceEffects)
  }, [look.theme, look.reduceEffects])
}

/** The app's own background (app-backdrop.tsx), at this window's size. */
function Background({
  layers,
  look,
}: {
  layers: Layer[]
  look: MiniState['look']
}) {
  const mode = look.backdrop
  const liquid = look.theme === 'liquid-glass'
  const cover = {
    '--lg-cover': layers.at(-1)?.colour,
  } as CSSProperties

  if (liquid && (mode === 'dim' || mode === 'off'))
    return (
      <div aria-hidden className="mini-back">
        <div className="lg-backdrop">
          {mode === 'dim' && (
            <>
              <div className="lg-backdrop-tint" style={cover} />
              <div className="lg-backdrop-glow" style={cover} />
            </>
          )}
        </div>
      </div>
    )

  const wash = liquid
    ? washOf.liquid[mode === 'vivid' ? 'vivid' : 'normal']
    : washOf.glass[mode === 'off' ? 'normal' : mode]
  return (
    <div aria-hidden className="mini-back bg-page">
      <div className="absolute inset-0" style={{ background: plainBackdrop }} />
      {mode !== 'off' &&
        layers.map((layer) => (
          <div
            key={layer.id}
            className="absolute -inset-[6%] animate-backdrop-in bg-cover bg-center"
            style={
              layer.blurred
                ? { backgroundImage: `url(${layer.blurred})` }
                : { background: plainBackdrop }
            }
          />
        ))}
      <div className="absolute inset-0" style={{ background: wash }} />
    </div>
  )
}

/** A piece of Liquid Glass; in Glass it is there without a look. */
function Glass({
  className,
  on,
  liquid,
  thickness,
}: {
  className: string
  on: boolean
  liquid: boolean
  thickness: GlassThickness
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!on || !ref.current) return
    return attachLens(ref.current, thickness, 'clear')
  }, [on, thickness])
  return (
    <div
      ref={ref}
      aria-hidden
      className={cn(className, liquid && `lg-glass lg-${thickness} lg-clear`)}
    />
  )
}

function Control({
  name,
  command,
  className,
  children,
  ...props
}: {
  name: string
  command: MiniCommand['do'] & ('previous' | 'next' | 'shuffle')
  className?: string
  children: ReactNode
  disabled: boolean
  'aria-pressed'?: boolean
}) {
  return (
    <Button
      variant="ghost"
      className={cn('mini-button', className)}
      aria-label={name}
      title={name}
      onClick={() => send({ do: command })}
      data-testid={`mini-${command}`}
      {...props}
    >
      {children}
    </Button>
  )
}

function Controls({ state }: { state: MiniState }) {
  const { t } = useTranslation()
  const { song, playing, shuffle } = state
  const play = t(`player.tooltips.${playing ? 'pause' : 'play'}`)
  return (
    <div className="mini-buttons">
      <Control
        name={t(`player.tooltips.shuffle.${shuffle ? 'disable' : 'enable'}`)}
        command="shuffle"
        className={clsx('mini-shuffle', shuffle && 'player-button-active')}
        disabled={!state.canShuffle}
        aria-pressed={shuffle}
      >
        <Shuffle />
      </Control>
      <Control
        name={t('player.tooltips.previous')}
        command="previous"
        className="mini-previous"
        disabled={!state.hasPrev}
      >
        <SkipBack className="fill-current" />
      </Control>
      <Button
        className="mini-button mini-play"
        aria-label={play}
        title={play}
        disabled={!song}
        onClick={() => send({ do: 'playPause' })}
        data-testid="mini-play"
      >
        <PlayPauseIcon playing={playing} />
      </Button>
      <Control
        name={t('player.tooltips.next')}
        command="next"
        disabled={!state.hasNext}
      >
        <SkipForward className="fill-current" />
      </Control>
      {state.liked !== null && <Like song={song} liked={state.liked} />}
    </div>
  )
}

function Like({ song, liked }: { song: MiniState['song']; liked: boolean }) {
  const { t } = useTranslation()
  const name = song
    ? t(`player.tooltips.${liked ? 'dislike' : 'like'}`, {
        song: song.title,
        artist: song.artist,
      })
    : t('rimelight.names.favorite')
  // It fills with a small jump once the like is there, if it was asked here.
  const [asked, setAsked] = useState<string | null>(null)
  return (
    <Button
      variant="ghost"
      className="mini-button mini-like"
      aria-label={name}
      title={name}
      aria-pressed={liked}
      disabled={!song}
      onClick={() => {
        setAsked(liked ? null : (song?.id ?? null))
        send({ do: 'like' })
      }}
      data-testid="mini-like"
    >
      <Heart
        className={clsx(
          liked && 'fill-red-500 text-red-500',
          liked && asked === song?.id && 'cp-heart-pop',
        )}
      />
    </Button>
  )
}

function Times({
  duration,
  className,
}: {
  duration: number
  className: string
}) {
  const second = useSecond(duration)
  return (
    <div className={cn('mini-times', className)} data-testid="mini-times">
      {convertSecondsToTime(second)} / {convertSecondsToTime(duration)}
    </div>
  )
}

function LyricsLine({ lines }: { lines: NonNullable<MiniState['lyrics']> }) {
  const line = useLine(lines)
  // Before the first line it is there already, but not yet lit.
  const { text } = lines[Math.max(0, line)] ?? { text: '' }
  return (
    <p
      key={line}
      className={clsx('mini-lyrics', line < 0 && 'mini-lyrics-to-come')}
      title={text || undefined}
      data-testid="mini-lyrics"
    >
      {text || '♪'}
    </p>
  )
}

function NextSongs({ songs }: { songs: MiniNextSong[] }) {
  const { t } = useTranslation()
  const pictures = usePage((s) => s.pictures)
  return (
    <section className="mini-next" aria-label={t('rimelight.mini.next')}>
      {songs.map(({ index, key, title, artist, cover }) => {
        const url =
          cover && (pictures[cover]?.row ?? pictures[cover]?.large ?? undefined)
        const name = t('rimelight.mini.playNow', { song: title, artist })
        return (
          <button
            type="button"
            key={key}
            className="border-white/[0.08] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-label={name}
            title={name}
            onClick={() => send({ do: 'play', index, key })}
            data-testid="mini-next-song"
          >
            <span className="mini-row-cover bg-white/[0.06]">
              {url && <img src={url} alt="" draggable={false} />}
            </span>
            <span className="mini-row-text">
              {title}
              <span className="text-foreground/60"> · {artist}</span>
            </span>
          </button>
        )
      })}
    </section>
  )
}

/** The time line at the foot: thin, and a little higher when pointed at. */
function Line({ state }: { state: MiniState }) {
  const { t } = useTranslation()
  const { duration, canSeek } = state
  const { preview, bind } = useSeeking(duration, canSeek)
  // The slider itself isn't seen. What a screen reader hears of it has to be
  // right while the keyboard is on it, so then it is drawn every second.
  const [focused, setFocused] = useState(false)
  const [, again] = useState(0)
  const place = preview ?? playbackClock.now()
  const [over, setOver] = useState<number | null>(null)
  return (
    <div
      className="mini-line"
      data-disabled={!canSeek || undefined}
      onPointerMove={(e) => {
        if (!canSeek) return
        const { left, width } = e.currentTarget.getBoundingClientRect()
        const part = (e.clientX - left) / width
        setOver(Math.round(Math.max(0, Math.min(1, part)) * duration))
      }}
      onPointerLeave={() => setOver(null)}
    >
      <div className="mini-track bg-white/20">
        {preview === null ? (
          <LiveFill
            duration={duration}
            variant="secondary"
            hidden={false}
            square
          />
        ) : (
          <span
            className="absolute inset-0 origin-left bg-secondary-foreground"
            style={{
              transform: `scaleX(${duration ? preview / duration : 0})`,
            }}
          />
        )}
      </div>
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={1}
        value={Math.min(place, duration || 1)}
        disabled={!canSeek}
        aria-label={t('rimelight.seek.label')}
        aria-valuetext={`${convertSecondsToTime(place)} / ${convertSecondsToTime(duration)}`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        data-testid="mini-seek"
        {...bind}
      />
      {focused && <EverySecond duration={duration} run={again} />}
      {over !== null && (
        <span
          className="mini-over cp-frost"
          style={{ '--mini-at': (preview ?? over) / duration } as CSSProperties}
          aria-hidden
        >
          {convertSecondsToTime(preview ?? over)}
        </span>
      )}
    </div>
  )
}

function EverySecond({
  duration,
  run,
}: {
  duration: number
  run: (second: number) => void
}) {
  const second = useSecond(duration)
  useEffect(() => run(second), [run, second])
  return null
}

function WindowButtons({
  onTop,
  canStay,
}: {
  onTop: boolean
  canStay: boolean
}) {
  const { t } = useTranslation()
  const back = t('rimelight.mini.back')
  const pin = t(`rimelight.mini.${canStay ? 'keepOnTop' : 'notOnTop'}`)
  return (
    <div className="mini-window">
      <button
        type="button"
        aria-label={back}
        title={back}
        onClick={() => send({ do: 'back' })}
        data-testid="mini-back"
      >
        <ExternalLink />
      </button>
      <button
        type="button"
        aria-label={pin}
        title={pin}
        aria-pressed={onTop}
        disabled={!canStay}
        onClick={() => send({ do: 'keepOnTop', on: !onTop })}
        data-testid="mini-pin"
      >
        <Pin className={clsx(onTop && 'fill-current')} />
      </button>
    </div>
  )
}

/** Hyprland gives a window without a frame no edges to take. */
function Handles() {
  const from = useRef<{ x: number; y: number } | null>(null)
  return (['right', 'bottom', 'corner'] as const).map((edge) => {
    const to = (e: React.PointerEvent) => {
      const at = from.current
      if (!at) return
      send({
        window: 'resize',
        width: edge === 'bottom' ? window.innerWidth : e.clientX + at.x,
        height: edge === 'right' ? window.innerHeight : e.clientY + at.y,
      })
    }
    return (
      <div
        key={edge}
        data-handle={edge}
        className="mini-handle"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          from.current = {
            x: window.innerWidth - e.clientX,
            y: window.innerHeight - e.clientY,
          }
        }}
        onPointerMove={to}
        onPointerUp={(e) => {
          to(e)
          from.current = null
        }}
        onPointerCancel={() => {
          from.current = null
        }}
      />
    )
  })
}

const SAID_MS = 1200
const NOTICE_MS = 5000

/** A few words after the wheel or a key, for what no layout may show. */
function useSaid(state: MiniState) {
  const { t } = useTranslation()
  const notOnTop = usePage((s) => s.notOnTop)
  const [about, setAbout] = useState<'volume' | 'shuffle' | 'repeat' | null>(
    null,
  )
  const [told, setTold] = useState(false)
  const timer = useRef(0)

  const say = useCallback((what: 'volume' | 'shuffle' | 'repeat') => {
    setAbout(what)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAbout(null), SAID_MS)
  }, [])

  useEffect(() => {
    if (!notOnTop) return
    const done = window.setTimeout(() => setTold(true), NOTICE_MS)
    return () => window.clearTimeout(done)
  }, [notOnTop])

  const words = {
    volume: state.volumeFixed
      ? t('rimelight.mini.volumeFixed')
      : t('rimelight.mini.volume', { volume: state.volume }),
    shuffle: t(`rimelight.mini.shuffle${state.shuffle ? 'On' : 'Off'}`),
    repeat: t(`rimelight.mini.repeat${state.repeat}`),
  }
  const said = about
    ? words[about]
    : notOnTop && !told
      ? t('rimelight.mini.notOnTop')
      : null
  return { said, say }
}

/** The app's shortcuts (player bar), and Ctrl+M to go back. */
function useKeys(
  state: MiniState,
  say: (what: 'volume' | 'shuffle' | 'repeat') => void,
) {
  const now = useRef(state)
  now.current = state
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { song, volumeFixed, canShuffle } = now.current
      const mod = e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
      const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
      const does: Record<string, () => void> = {
        KeyM: () => !e.repeat && send({ do: 'back' }),
        ArrowLeft: () => song && send({ do: 'previous' }),
        ArrowRight: () => song && send({ do: 'next' }),
        ArrowUp: () => volume(true),
        ArrowDown: () => volume(false),
        KeyS: () => {
          if (!canShuffle || e.repeat) return
          send({ do: 'shuffle' })
          say('shuffle')
        },
        KeyR: () => {
          if (!song || e.repeat) return
          send({ do: 'repeat' })
          say('repeat')
        },
      }
      const volume = (up: boolean) => {
        if (!song) return
        say('volume')
        if (!volumeFixed) send({ do: 'volume', up })
      }
      const run =
        plain && e.code === 'Space'
          ? () => song && !e.repeat && send({ do: 'playPause' })
          : mod && does[e.code]
      if (!run) return
      // Also when there is nothing to do: Ctrl+R would load the page again.
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [say])
}
