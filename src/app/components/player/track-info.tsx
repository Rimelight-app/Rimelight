import randomCSSHexColor from '@chriscodesthings/random-css-hex-color'
import { AudioLines, Maximize2 } from 'lucide-react'
import { useCallback } from 'react'
import { Fragment } from 'react/jsx-runtime'
import { useTranslation } from 'react-i18next'
import { LazyLoadImage } from 'react-lazy-load-image-component'
import { Link } from 'react-router-dom'
import { songArtworkArtists } from '@/api/artworkArtists'
import { AnimatedCoverVideo } from '@/app/components/album/animated-cover-video'
import { setBarCover } from '@/app/components/fullscreen/cover-flight'
import { MarqueeTitle } from '@/app/components/fullscreen/marquee-title'
import { ImageLoader } from '@/app/components/image-loader'
import { ArtistLine } from '@/app/components/player/artist-line'
import { SongRating } from '@/app/components/rating/song-rating'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'
import { isUsingLocalLibrary } from '@/service/local-library'
import { isLocalSongId } from '@/service/queue-sync'
import { useIsMpvSession } from '@/store/bitperfect.store'
import { usePlayerFullscreen, useSongColor } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { ISong } from '@/types/responses/song'
import { getAudioQuality } from '@/utils/audioQuality'
import { getAverageColor } from '@/utils/getAverageColor'
import { logger } from '@/utils/logger'
import { builtinStream } from '@/utils/song-stream-rules'

export function TrackInfo({ song }: { song: ISong | undefined }) {
  const { t } = useTranslation()
  const { setCurrentSongColor, currentSongColor } = useSongColor()
  const { setIsFullscreen } = usePlayerFullscreen()

  const getImageElement = useCallback(() => {
    return document.getElementById('track-song-image') as HTMLImageElement
  }, [])

  const getImageColor = useCallback(async () => {
    const img = getImageElement()
    if (!img) return
    const { src } = img

    let color = randomCSSHexColor(true)

    try {
      color = (await getAverageColor(img)).hex
      logger.info('[TrackInfo] - Getting Image Average Color', {
        color,
      })
    } catch {
      logger.error('[TrackInfo] - Unable to get image average color.')
    }

    // Another song's cover is there by now: this colour is the old one's.
    if (getImageElement()?.src !== src) return

    if (color !== currentSongColor) {
      setCurrentSongColor(color)
    }
  }, [currentSongColor, setCurrentSongColor, getImageElement])

  function handleError() {
    const img = getImageElement()
    if (!img) return

    img.crossOrigin = null
  }

  if (!song) {
    return (
      <Fragment>
        <div className="cp-player-cover size-[54px] flex justify-center items-center bg-white/[0.06] rounded-[14px] text-white/50">
          <AudioLines data-testid="song-no-playing-icon" />
        </div>
        <div className="flex flex-col justify-center">
          <span
            className="text-sm font-medium"
            data-testid="song-no-playing-label"
          >
            {t('player.noSongPlaying')}
          </span>
        </div>
      </Fragment>
    )
  }

  return (
    <Fragment>
      <button
        type="button"
        className="cp-player-cover group relative shrink-0 cursor-pointer rounded-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        onClick={() => setIsFullscreen(true)}
        aria-label={t('rimelight.openNowPlaying')}
        title={t('rimelight.openNowPlaying')}
      >
        <div
          ref={setBarCover}
          className="cp-player-cover min-w-[54px] max-w-[54px] aspect-square bg-cover bg-center bg-white/5 rounded-[14px] overflow-hidden shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)] relative"
        >
          <div
            data-cover-hover
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/0 text-white opacity-0 transition-all duration-200 group-hover:bg-black/45 group-hover:opacity-100"
          >
            <Maximize2 className="size-4" strokeWidth={2} />
          </div>
          <ImageLoader id={song.coverArt} type="song" size={400}>
            {(src) => (
              <LazyLoadImage
                key={song.id}
                id="track-song-image"
                src={src}
                width="100%"
                height="100%"
                crossOrigin="anonymous"
                effect="opacity"
                className="aspect-square object-cover w-full h-full bg-skeleton text-transparent"
                data-testid="track-image"
                alt={`${song.artist} - ${song.title}`}
                onLoad={getImageColor}
                onError={handleError}
              />
            )}
          </ImageLoader>

          <AnimatedCoverVideo
            artists={songArtworkArtists(song)}
            album={song.album}
            screen="playerBar"
          />
        </div>
      </button>
      <div className="flex flex-col justify-center w-full overflow-hidden">
        <MarqueeTitle gap="mr-2">
          <Link to={ROUTES.ALBUM.PAGE(song.albumId)} tabIndex={-1}>
            <span
              className="text-sm font-medium hover:underline cursor-pointer"
              data-testid="track-title"
            >
              {song.title}
            </span>
          </Link>
        </MarqueeTitle>
        {/* Artist, then the output info when it fits (see ArtistLine). */}
        <ArtistLine song={song} />
        {/* The stars hide when the bar is too narrow (see .cp-track-meta). */}
        <div className="cp-track-meta mt-1 flex min-w-0 items-center gap-1">
          <TrackQuality song={song} />
          <SongRating
            song={song}
            size="xs"
            className="cp-track-stars -ml-[1.5px]"
          />
        </div>
      </div>
    </Fragment>
  )
}

/** The song's own format and quality, next to the stars. */
function TrackQuality({ song }: { song: ISong }) {
  const { format, details, lossless, hiRes } = getAudioQuality(song)
  const { showQuality, maxBitRate, streamFormat } = useRimelightSettings()
  const mpv = useIsMpvSession()
  if (!showQuality) return null
  // Music on this computer: the local server converts ALAC to FLAC.
  const local = isUsingLocalLibrary() || isLocalSongId(song.id)
  // The mpv engine always streams the original file.
  const converted = mpv
    ? null
    : builtinStream(song, { maxBitRate, streamFormat }).converted

  return (
    <div
      className="flex min-w-0 items-center gap-1.5 text-[11px] leading-none text-white/50 whitespace-nowrap"
      data-testid="track-quality"
    >
      <span
        className={cn(
          'rounded-full px-1.5 py-[3px] text-[10px] font-semibold tracking-wide',
          hiRes
            ? 'bg-white/90 text-[#121216]'
            : lossless
              ? 'bg-white/[0.16] text-white/90'
              : 'bg-white/[0.08] text-white/70',
        )}
      >
        {hiRes ? `${format} · HI-RES` : format}
      </span>
      {/* Values that don't fit wrap onto a hidden second line, so the last
          one (the bitrate) drops out whole instead of being cut ("1411 k…"). */}
      <span className="flex h-[11px] min-w-0 flex-wrap gap-x-1 overflow-hidden tabular-nums">
        {details.map((value, index) => (
          <span key={value} className="whitespace-nowrap">
            {index > 0 && '· '}
            {value}
          </span>
        ))}
        {converted && (
          <span className="whitespace-nowrap text-white/70">
            {converted.kbps
              ? `→ ${converted.format.toUpperCase()} ${converted.kbps} kbps`
              : `→ Converted to ${local ? 'FLAC' : converted.format.toUpperCase()}`}
          </span>
        )}
      </span>
    </div>
  )
}
