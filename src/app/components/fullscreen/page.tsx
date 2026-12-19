import clsx from 'clsx'
import { ChevronDown, ListMusic, MicVocal } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { songArtworkArtists } from '@/api/artworkArtists'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { AnimatedCoverVideo } from '@/app/components/album/animated-cover-video'
import { ImageLoader } from '@/app/components/image-loader'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { SongRating } from '@/app/components/rating/song-rating'
import { Drawer, DrawerContent, DrawerTitle } from '@/app/components/ui/drawer'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useAppWindow } from '@/app/hooks/use-app-window'
import { useAppStore } from '@/store/app.store'
import { usePlayerCurrentSong, usePlayerFullscreen } from '@/store/player.store'
import { loadCover } from '@/utils/coverImage'
import { isLinux, isWindows } from '@/utils/desktop'
import { FullscreenControls } from './controls'
import { FullscreenDragHandler } from './drag-handler'
import { GradientBackdrop } from './gradient-backdrop'
import { LikeButton } from './like-button'
import { LyricsTab } from './lyrics'
import { FullscreenProgress } from './progress'
import { FullscreenSongQueue } from './queue'
import { twoFrames, useFullscreenStage } from './stage'
import { VolumeContainer } from './volume-container'

const MemoBackdrop = memo(GradientBackdrop)
const MemoLyrics = memo(LyricsTab)
const MemoQueue = memo(FullscreenSongQueue)

type Panel = 'lyrics' | 'queue' | 'none'

export function FullscreenMode() {
  const { handleDrawerAnimationEnd } = useAppWindow()
  const { isFullscreen, setIsFullscreen } = usePlayerFullscreen()
  // Keep the player mounted while the sheet slides down, so closing does not
  // show an empty gradient. Unmounted once the close animation is over.
  const [showContent, setShowContent] = useState(isFullscreen)
  // True once the sheet has finished sliding in. Its glass blur is then
  // switched off (themes.css): the opaque backdrop covers it completely, yet
  // the compositor redrew it for every backdrop frame. While the sheet moves,
  // its anti-aliased top edge lets the blurred page through, so the blur
  // stays on for the open and close animations and nothing looks different.
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (isFullscreen) {
      setShowContent(true)
      return
    }
    setSettled(false)
    const timer = window.setTimeout(() => setShowContent(false), 700)
    return () => window.clearTimeout(timer)
  }, [isFullscreen])

  // Liquid Glass (0.7.0): the sheet starts to move only once what it shows is
  // ready, and the page behind is drawn again before it slides down, so it
  // slides smoothly instead of jumping in with a grey block (Hristo's
  // recording, 15 Dec 2026). Glass keeps opening at once (drawerOpen follows
  // isFullscreen).
  const liquid = useIsLiquid()
  const song = usePlayerCurrentSong()
  const [liquidOpen, setLiquidOpen] = useState(isFullscreen)
  const coverRef = useRef(song?.coverArt)
  coverRef.current = song?.coverArt
  useEffect(() => {
    if (!liquid) return
    let cancelled = false
    if (isFullscreen) {
      useFullscreenStage.setState({ lensPaused: true })
      // The cover (big one and the backdrop's small one) decoded first; at
      // most 250 ms, so a slow server doesn't hold the player back.
      const id = coverRef.current
      const ready = id
        ? Promise.all(
            ['800', '150'].map((size) =>
              loadCover(getSimpleCoverArtUrl(id, 'song', size))
                .then((img) => img.decode?.())
                .catch(() => undefined),
            ),
          )
        : Promise.resolve()
      Promise.race([ready, new Promise((r) => setTimeout(r, 250))])
        .then(twoFrames)
        .then(() => {
          if (!cancelled) setLiquidOpen(true)
        })
    } else {
      // Show the page behind first, then slide down over it.
      useFullscreenStage.setState({ behindHidden: false })
      twoFrames().then(() => {
        if (!cancelled) setLiquidOpen(false)
      })
      // In case the close animation's end isn't reported (e.g. closed while
      // still opening), the bending comes back anyway.
      const t = window.setTimeout(
        () => useFullscreenStage.setState({ lensPaused: false }),
        900,
      )
      return () => {
        cancelled = true
        window.clearTimeout(t)
      }
    }
    return () => {
      cancelled = true
    }
  }, [isFullscreen, liquid])
  const drawerOpen = liquid ? isFullscreen && liquidOpen : isFullscreen

  return (
    <Drawer
      open={drawerOpen}
      onOpenChange={setIsFullscreen}
      fixed={true}
      handleOnly={true}
      disablePreventScroll={true}
      dismissible={true}
      modal={false}
    >
      <DrawerTitle className="sr-only">Now playing</DrawerTitle>
      <DrawerContent
        onAnimationEnd={(event) => {
          handleDrawerAnimationEnd(event)
          if (event.target === event.currentTarget) {
            const open = event.currentTarget.dataset.state === 'open'
            setSettled(open)
            // Liquid Glass: hide the page behind only once covered; the
            // glass bends again once the sheet has gone.
            if (liquid)
              useFullscreenStage.setState(
                open ? { behindHidden: true } : { lensPaused: false },
              )
          }
        }}
        data-cp-settled={settled && isFullscreen ? '' : undefined}
        className="cp-fullscreen-drawer h-screen w-screen rounded-t-none border-none select-none cursor-default mt-0 bg-transparent"
        showHandle={false}
        aria-describedby={undefined}
      >
        <MemoBackdrop />
        <FullscreenDragHandler />
        {showContent && <NowPlaying onClose={() => setIsFullscreen(false)} />}
      </DrawerContent>
    </Drawer>
  )
}

// Keep the last decoded artwork visible while the next track loads.
// The video overlay stays mounted independently above these two images.
function TrackCover({ src, alt }: { src?: string; alt: string }) {
  const [shown, setShown] = useState<string>()
  const [previous, setPrevious] = useState<string>()
  useEffect(() => {
    if (!src) {
      setPrevious(undefined)
      setShown(undefined)
      return
    }
    if (src === shown) return
    let stale = false
    const image = new Image()
    image.src = src
    image.decode().then(
      () => {
        if (stale) return
        setPrevious(shown)
        setShown(src)
      },
      () => {
        if (!stale) {
          setPrevious(undefined)
          setShown(undefined)
        }
      },
    )
    return () => {
      stale = true
    }
  }, [src, shown])
  if (!src || !shown) return null
  return (
    <>
      {previous && (
        <img
          key={previous}
          alt=""
          src={previous}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <img
        key={shown}
        src={shown}
        alt={shown === src ? alt : ''}
        className="relative h-full w-full object-cover cp-cover-in"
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
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? 'none' : p))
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
            className="relative aspect-square w-full overflow-hidden rounded-[24px] bg-white/5 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-white/10"
            data-testid="fullscreen-cover"
          >
            <ImageLoader id={song.coverArt} type="song" size={800}>
              {(src) => (
                <TrackCover src={src} alt={`${song.artist} - ${song.title}`} />
              )}
            </ImageLoader>
            {/* Live cover over the static one once it has a frame; the same
                shared player as the album page and player bar. */}
            <AnimatedCoverVideo
              artists={songArtworkArtists(song)}
              album={song.album}
              screen="fullscreen"
            />
          </div>

          <div>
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
