import clsx from 'clsx'
import { ComponentPropsWithRef } from 'react'
import { LazyLoadImage } from 'react-lazy-load-image-component'
import { EqualizerBars } from '@/app/components/icons/equalizer-bars'
import { ImageLoader } from '@/app/components/image-loader'
import { ISong } from '@/types/responses/song'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type QueueItemProps = ComponentPropsWithRef<'div'> & {
  song: ISong
  index: number
  isPlaying: boolean
  onRemove: () => void
}

export function QueueItem({
  song,
  isPlaying,
  index,
  style,
  onRemove,
  ...props
}: QueueItemProps) {
  const { t } = useTranslation()
  return (
    <div
      className={clsx([
        'group/row flex items-center outline-none w-[calc(100%-10px)] h-16 text-sm rounded-2xl cursor-pointer',
        'text-white/85 transition-colors duration-200 hover:bg-white/[0.08]',
        'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70',
        'data-[state=active]:bg-white/[0.14] data-[state=active]:text-white data-[state=active]:ring-1 data-[state=active]:ring-white/10',
        'data-[dragging]:bg-white/[0.16] data-[dragging]:ring-1 data-[dragging]:ring-white/15 data-[dragging]:shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)]',
      ])}
      style={{
        backfaceVisibility: 'visible',
        ...style,
      }}
      {...props}
    >
      <div className="w-[54px] h-full flex items-center justify-center text-center font-medium">
        {isPlaying ? (
          <div className="w-6 flex items-center">
            <div className="w-6 h-6 flex items-center justify-center">
              <EqualizerBars size={20} className="text-white mb-1" />
            </div>
          </div>
        ) : (
          <div className="w-6 h-6 text-center flex justify-center items-center text-shadow-lg">
            <p>{index + 1}</p>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 items-center">
        <div className="w-10 h-10 bg-white/5 rounded-[10px] overflow-hidden mr-3 shrink-0">
          <ImageLoader id={song.coverArt} type="song" size={100}>
            {(src) => (
              <LazyLoadImage
                src={src}
                effect="opacity"
                className="w-10 h-10 rounded-[10px] object-cover text-transparent"
                alt={`${song.title} - ${song.artist}`}
              />
            )}
          </ImageLoader>
        </div>
        <div className="flex min-w-0 flex-1 flex-col pr-2">
          <span className="truncate font-semibold" title={song.title}>
            {song.title}
          </span>
          <QueueArtists song={song} />
        </div>
      </div>
      {/* The time and Remove share one place, so nothing moves under the
          pointer: the button takes the time's place while the row is pointed
          at or has the keyboard. */}
      <div className="relative w-[84px] shrink-0 text-center text-white/55 tabular-nums">
        <span className="transition-opacity duration-150 group-focus-within/row:opacity-0 group-hover/row:opacity-0">
          {convertSecondsToTime(song.duration)}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-label={t('rimelight.queue.remove', { title: song.title })}
          title={t('rimelight.queue.removeShort')}
          data-testid="queue-remove"
          className="absolute left-1/2 top-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white/70 opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-white/10 hover:text-white group-focus-within/row:opacity-100 group-hover/row:opacity-100"
          // A press here is not the start of a drag, nor a click on the row.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <XIcon className="size-4" strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  )
}

/**
 * Artist line: every artist on one line, comma-separated, cut with "…" when
 * it doesn't fit (the full list shows on hover), like the title above it.
 */
function QueueArtists({ song }: { song: ISong }) {
  const { artist, artists } = song
  const names =
    artists && artists.length > 1
      ? artists.map(({ name }) => name).join(', ')
      : artist

  return (
    <p className="truncate font-normal text-sm opacity-70" title={names}>
      {names}
    </p>
  )
}
