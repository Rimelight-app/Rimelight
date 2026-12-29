import clsx from 'clsx'
import { ChevronDown, ListMusic, MicVocal } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { songArtworkArtists } from '@/api/artworkArtists'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { AnimatedCoverVideo } from '@/app/components/album/animated-cover-video'
import { NoCover } from '@/app/components/cover'
import { ImageLoader } from '@/app/components/image-loader'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { SongRating } from '@/app/components/rating/song-rating'
import { Drawer, DrawerContent, DrawerTitle } from '@/app/components/ui/drawer'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useAppWindow } from '@/app/hooks/use-app-window'
import { isPlayerOff, useToggleKey } from '@/app/hooks/use-audio-hotkeys'
import { useReducedMotion } from '@/app/hooks/use-reduced-motion'
import { useTranslation } from '@/i18n'
import { shortcuts } from '@/shortcuts'
import { useAppStore } from '@/store/app.store'
import {
  usePlayerCurrentSong,
  usePlayerFullscreen,
  usePlayerStore,
} from '@/store/player.store'
import { COVER_SIZE } from '@/utils/cover-size'
import { loadCover } from '@/utils/coverImage'
import { isLinux, isWindows } from '@/utils/desktop'
import { FullscreenControls } from './controls'
import {
  barStill,
  setBigPicture,
  setFullCover,
  stopFlight,
} from './cover-flight'
import { FullscreenDragHandler } from './drag-handler'
import { GradientBackdrop } from './gradient-backdrop'
import { LikeButton } from './like-button'
import { LyricsTab } from './lyrics'
import { FullscreenProgress } from './progress'
import { FullscreenSongQueue } from './queue'
import { createSheetMotion } from './sheet-motion'
import { useFullscreenStage } from './stage'
import { VolumeContainer } from './volume-container'

const MemoBackdrop = memo(GradientBackdrop)
const MemoLyrics = memo(LyricsTab)
const MemoQueue = memo(FullscreenSongQueue)

type Panel = 'lyrics' | 'queue' | 'none'

/**
 * The fullscreen player. Its sheet and the cover that travels with it are
 * moved by sheet-motion.ts (0.7.5); this decides when, and what is mounted.
 * vaul's drawer still owns the dialog: Escape, layers and dismissal.
 */
export function FullscreenMode() {
  const { handleFullscreen } = useAppWindow()
  const { isFullscreen, setIsFullscreen } = usePlayerFullscreen()
  // Mounted from the press that opens it until it has slid out again.
  const [mounted, setMounted] = useState(isFullscreen)
  // True once the sheet has finished sliding in. Its glass blur is then
  // switched off (themes.css): the opaque backdrop covers it completely, yet
  // the compositor redrew it for every backdrop frame. While the sheet moves,
  // its anti-aliased top edge lets the blurred page through, so the blur
  // stays on for the open and close animations and nothing looks different.
  const [settled, setSettled] = useState(false)
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  const liquid = useIsLiquid()
  const still = useReducedMotion()
  const invoker = useRef<HTMLElement | null>(null)

  const windowRef = useRef(handleFullscreen)
  windowRef.current = handleFullscreen
  const [motion] = useState(() =>
    createSheetMotion((to) => {
      // Arrived. Open: the page behind is covered and isn't drawn.
      // Closed: the glass bends again and the player goes.
      setSettled(to === 1)
      if (to) useFullscreenStage.setState({ behindHidden: true })
      else {
        useFullscreenStage.setState({ behindHidden: false, lensPaused: false })
        setMounted(false)
      }
      windowRef.current(to === 1)
    }),
  )

  useLayoutEffect(() => {
    if (!isFullscreen) return
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused !== document.body)
      invoker.current = focused
    // The big cover and the backdrop's small one start loading now, next to
    // everything else; the slide doesn't wait for them (until 0.7.4 Liquid
    // Glass waited up to 250 ms). The picture that travels is the bar's.
    const art = usePlayerStore.getState().songlist.currentSong?.coverArt
    if (art)
      for (const size of [COVER_SIZE.full, COVER_SIZE.colours])
        loadCover(getSimpleCoverArtUrl(art, 'song', size)).catch(() => {})
    setMounted(true)
  }, [isFullscreen])

  useLayoutEffect(() => {
    motion.attach(sheet)
    // The keyboard goes with the player, so Tab doesn't reach what it covers.
    sheet?.focus({ preventScroll: true })
    return () => motion.attach(null)
  }, [motion, sheet])

  // The page behind can't be seen: Tab doesn't end there, and a search box
  // that takes the focus on its own (the page changed behind the player) gives
  // it back, or the next key would type into it.
  useLayoutEffect(() => {
    if (!sheet || !isFullscreen) return
    const keep = ({ target }: FocusEvent) => {
      if (target instanceof Element && target.closest('.cp-behind-fullscreen'))
        sheet.focus({ preventScroll: true })
    }
    document.addEventListener('focusin', keep)
    return () => document.removeEventListener('focusin', keep)
  }, [isFullscreen, sheet])

  useLayoutEffect(() => {
    if (!sheet) return
    sheet.inert = !isFullscreen
    if (isFullscreen) {
      // Liquid Glass: nothing bends while the sheet moves over it. No waiting
      // for that to be drawn (two frames until 0.7.4): the sheet sets off in
      // the frame that has it, from out of sight.
      if (liquid) useFullscreenStage.setState({ lensPaused: true })
      motion.go(1, { still })
      return
    }
    setSettled(false)
    const back = () => {
      const el = invoker.current
      const now = document.activeElement
      if (
        el?.isConnected &&
        (!now || now === document.body || sheet.contains(now))
      )
        el.focus({ preventScroll: true })
    }
    // Closed before it set off (Escape at once): nothing to slide out.
    if (!motion.moving() && motion.progress() === 0) {
      useFullscreenStage.setState({ behindHidden: false, lensPaused: false })
      setMounted(false)
      back()
      return
    }
    // The page behind is there again in the frame in which the sheet starts
    // to uncover it.
    useFullscreenStage.setState({ behindHidden: false })
    // Once it is there again.
    queueMicrotask(back)
    motion.go(0, { still })
  }, [isFullscreen, liquid, motion, sheet, still])

  // Reduced motion turned on half-way: straight to where it was going.
  useLayoutEffect(() => {
    if (still) motion.finish()
  }, [motion, still])

  return (
    <Drawer
      open={mounted}
      onOpenChange={setIsFullscreen}
      fixed={true}
      handleOnly={true}
      disablePreventScroll={true}
      dismissible={true}
      modal={false}
    >
      <DrawerTitle className="sr-only">Now playing</DrawerTitle>
      <DrawerContent
        ref={setSheet}
        data-cp-settled={settled && isFullscreen ? '' : undefined}
        className="cp-fullscreen-drawer h-screen w-screen rounded-t-none border-none select-none cursor-default mt-0 bg-transparent outline-none"
        showHandle={false}
        aria-describedby={undefined}
      >
        <MemoBackdrop />
        <FullscreenDragHandler />
        <NowPlaying onClose={() => setIsFullscreen(false)} />
      </DrawerContent>
    </Drawer>
  )
}

type Shown = { src: string; cors: boolean; art?: string; fade: boolean }

/**
 * The still cover. It starts with the player bar's picture when that is the
 * same artwork (it is on screen already), and changes to the big one without
 * a fade; another song's cover fades in over the last one, which stays until
 * the new one is decoded. The video overlay stays mounted independently above.
 */
function TrackCover({
  src,
  art,
  alt,
}: {
  src?: string
  art?: string
  alt: string
}) {
  const [shown, setShown] = useState<Shown | null>(() => {
    const still = barStill(art)
    return still ? { ...still, art, fade: false } : null
  })
  const [previous, setPrevious] = useState<Shown>()
  useEffect(() => {
    if (!src) {
      setPrevious(undefined)
      setShown(null)
      setBigPicture(null)
      return
    }
    let stale = false
    // With CORS first, like the bar's picture and the loading above: one
    // copy in the cache for all of them. A server without it: as before.
    const load = async () => {
      const image = await loadCover(src).catch(() => {
        const plain = new Image()
        plain.src = src
        return plain
      })
      await image.decode()
      return image
    }
    load().then(
      (image) => {
        if (stale) return
        setBigPicture(image)
        setShown((now) => {
          if (now?.src === image.src) return now
          const same = now !== null && now.art === art
          setPrevious(now ?? undefined)
          return {
            src: image.src,
            cors: image.crossOrigin !== null,
            art,
            fade: !same,
          }
        })
      },
      () => {
        if (stale) return
        setPrevious(undefined)
        setShown((now) => (now?.art === art ? now : null))
      },
    )
    return () => {
      stale = true
    }
  }, [src, art])
  useEffect(() => () => setBigPicture(null), [])
  if (!src || !shown) return null
  return (
    <>
      {previous && previous.src !== shown.src && (
        <img
          key={previous.src}
          alt=""
          src={previous.src}
          crossOrigin={previous.cors ? 'anonymous' : undefined}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <img
        key={shown.src}
        src={shown.src}
        crossOrigin={shown.cors ? 'anonymous' : undefined}
        decoding="sync"
        alt={shown.art === art ? alt : ''}
        className={clsx(
          'relative h-full w-full object-cover',
          shown.fade && 'cp-cover-in',
        )}
        onLoad={() => {
          if (!shown.fade) setPrevious(undefined)
        }}
        onAnimationEnd={() => setPrevious(undefined)}
      />
    </>
  )
}

function TopButton({
  label,
  active,
  onClick,
  children,
  testId,
}: {
  testId?: string
  label: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <SimpleTooltip text={label} side="bottom" delay={300}>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        data-testid={testId}
        className={clsx(
          'electron-no-drag inline-flex size-9 items-center justify-center rounded-full',
          'text-white/70 transition-colors duration-200 hover:text-white hover:bg-white/10',
          active && 'bg-white/[0.16] text-white',
        )}
      >
        {children}
        <span className="sr-only">{label}</span>
      </button>
    </SimpleTooltip>
  )
}

function NowPlaying({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [panel, setPanel] = useState<Panel>('lyrics')
  const song = usePlayerCurrentSong()
  const hideFavorites = useAppStore().pages.hideFavoritesSection
  const toggle = (p: Panel) => {
    // The cover is about to rest somewhere else.
    stopFlight('panel changed')
    setPanel((cur) => (cur === p ? 'none' : p))
  }
  const open = usePlayerFullscreen().isFullscreen
  const byKey = (p: Panel) => () => !isPlayerOff() && toggle(p)
  useToggleKey(shortcuts.lyrics.keys, byKey('lyrics'), open)
  useToggleKey(shortcuts.queue.keys, byKey('queue'), open)
  const hasPanel = panel !== 'none'

  return (
    <div className="absolute inset-0 z-10 flex flex-col text-white">
      {/* Top bar */}
      <div
        className={clsx(
          'electron-drag flex h-[--header-height] shrink-0 items-center justify-between pl-4 pt-1',
          isLinux && 'pr-[118px]',
          isWindows && 'pr-[146px]',
          !isLinux && !isWindows && 'pr-4',
        )}
      >
        <TopButton label={t('rimelight.close')} onClick={onClose}>
          <ChevronDown className="size-5" strokeWidth={1.75} />
        </TopButton>
        <div className="glass-chip electron-no-drag flex items-center gap-0.5 rounded-full p-0.5">
          <TopButton
            label={t('fullscreen.lyrics')}
            active={panel === 'lyrics'}
            onClick={() => toggle('lyrics')}
          >
            <MicVocal className="size-[17px]" strokeWidth={1.75} />
          </TopButton>
          <TopButton
            label={t('fullscreen.queue')}
            active={panel === 'queue'}
            onClick={() => toggle('queue')}
            testId="fs-queue-toggle"
          >
            <ListMusic className="size-[17px]" strokeWidth={1.75} />
          </TopButton>
        </div>
      </div>

      {/* Body */}
      <div
        className={clsx(
          'grid min-h-0 flex-1 items-center gap-12 px-12 2xl:gap-20 2xl:px-20',
          'pb-10',
          hasPanel
            ? 'grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]'
            : 'grid-cols-1',
        )}
      >
        {/* Player column */}
        <div className="mx-auto flex w-full max-w-[min(540px,45vh)] flex-col gap-5">
          <div
            ref={setFullCover}
            className="relative aspect-square w-full overflow-hidden rounded-[24px] bg-white/5 shadow-cover-fullscreen ring-1 ring-white/10"
            data-testid="fullscreen-cover"
          >
            <ImageLoader id={song.coverArt} type="song" size={COVER_SIZE.full}>
              {(src) => (
                <TrackCover
                  src={src}
                  art={song.coverArt}
                  alt={`${song.artist} - ${song.title}`}
                />
              )}
            </ImageLoader>
            {!song.coverArt && <NoCover />}
            {/* Live cover over the static one once it has a frame; the same
                shared player as the album page and player bar. */}
            <AnimatedCoverVideo
              artists={songArtworkArtists(song)}
              album={song.album}
              screen="fullscreen"
            />
          </div>

          {/* Positioned, as the cover is: else its shadow would lie over it. */}
          <div className="relative">
            <div className="flex items-start justify-between gap-4">
              <h2 className="min-w-0 flex-1 truncate text-3xl font-bold tracking-tight 2xl:text-4xl">
                {song.title}
              </h2>
              {!hideFavorites && <LikeButton />}
            </div>
            {/* Full width under the title and heart: the stars end at the
                cover's right edge and leave the rest to artist and album. */}
            <div className="cp-fs-title mt-1.5 flex min-w-0 items-center gap-3">
              <p className="min-w-0 truncate text-[17px] text-white/65">
                {song.artist}
                {song.album ? ` · ${song.album}` : ''}
              </p>
              <SongRating
                song={song}
                size="md"
                className="cp-fs-stars ml-auto shrink-0"
              />
            </div>
          </div>

          <FullscreenProgress />

          <div className="flex items-center justify-center gap-3">
            <FullscreenControls />
          </div>

          <div className="mx-auto w-full max-w-[340px]">
            <VolumeContainer />
          </div>
        </div>

        {/* Lyrics / queue column */}
        {hasPanel && (
          <div className="h-full min-h-0 py-4">
            {panel === 'lyrics' ? <MemoLyrics /> : <MemoQueue />}
          </div>
        )}
      </div>
    </div>
  )
}
