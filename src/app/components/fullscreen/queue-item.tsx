import clsx from 'clsx'
import { XIcon } from 'lucide-react'
import { type CSSProperties, memo } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { Cover } from '@/app/components/cover'
import { EqualizerBars } from '@/app/components/icons/equalizer-bars'
import { curve, times } from '@/design/tokens'
import i18n from '@/i18n'
import { ISong } from '@/types/responses/song'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import { COVER_SIZE } from '@/utils/cover-size'

/** How long a row takes to its new place. */
export const GLIDE_MS = times.rowGlide

interface QueueItemProps {
  song: ISong
  index: number
  /** Songs in the queue. */
  count: number
  /** Its place, pixels from the top of the list. */
  y: number
  /** To that place in GLIDE_MS, not at once. */
  glide: boolean
  isDragged: boolean
  isCurrent: boolean
  isPlaying: boolean
  /** The one row that takes the Tab key. */
  hasFocus: boolean
  /** Its menu is open: it stays lit. */
  hasMenu: boolean
}

/**
 * One row of the queue; scrolling gives it the next song. The list itself has
 * the clicks, the keys and the drag (queue.tsx).
 */
export const QueueItem = memo(function QueueItem({
  song,
  index,
  count,
  y,
  glide,
  isDragged,
  isCurrent,
  isPlaying,
  hasFocus,
  hasMenu,
}: QueueItemProps) {
  return (
    <div
      data-row-index={index}
      data-state={isCurrent ? 'active' : 'inactive'}
      data-dragging={isDragged ? '' : undefined}
      data-menu={hasMenu ? '' : undefined}
      role="listitem"
      aria-current={isCurrent || undefined}
      aria-label={`${index + 1}. ${song.title} – ${song.artist}`}
      aria-posinset={index + 1}
      aria-setsize={count}
      tabIndex={hasFocus ? 0 : -1}
      className={clsx([
        'group/row absolute top-0 flex items-center outline-none w-[calc(100%-10px)] h-16 text-sm rounded-2xl cursor-pointer',
        'text-white/85 hover:bg-white/[0.08] data-[menu]:bg-white/[0.08]',
        'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70',
        'data-[state=active]:bg-white/[0.14] data-[state=active]:text-white data-[state=active]:ring-1 data-[state=active]:ring-white/10',
        'data-[dragging]:bg-white/[0.16] data-[dragging]:ring-1 data-[dragging]:ring-white/15 data-[dragging]:shadow-row-lifted',
      ])}
      style={
        {
          transform: `translateY(${y}px)`,
          zIndex: isDragged ? 10 : undefined,
          transition: glide
            ? `transform ${GLIDE_MS}ms ${curve('press')}`
            : 'none',
          readingOrder: `${index}`,
        } as CSSProperties
      }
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
          <Cover
            src={
              song.coverArt
                ? getSimpleCoverArtUrl(song.coverArt, 'song', COVER_SIZE.row)
                : undefined
            }
            className="w-10 h-10 rounded-[10px] object-cover text-transparent"
            alt={`${song.title} - ${song.artist}`}
          />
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
          aria-label={i18n.t('rimelight.queue.remove', { title: song.title })}
          title={i18n.t('rimelight.queue.removeShort')}
          data-testid="queue-remove"
          className="absolute left-1/2 top-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white/70 opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-white/10 hover:text-white group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        >
          <XIcon className="size-4" strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  )
})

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
