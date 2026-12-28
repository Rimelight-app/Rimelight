import { clsx } from 'clsx'
import { EllipsisVertical, Heart, PauseIcon, PlayIcon } from 'lucide-react'
import { type ComponentPropsWithRef, memo, useRef, useState } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { Cover } from '@/app/components/cover'
import { Dot } from '@/app/components/dot'
import { EqualizerBars } from '@/app/components/icons/equalizer-bars'
import { Badge } from '@/app/components/ui/badge'
import { Button } from '@/app/components/ui/button'
import { motionReduced } from '@/app/hooks/use-reduced-motion'
import { times } from '@/design/tokens'
import i18n from '@/i18n'
import { queryClient } from '@/lib/queryClient'
import { cn } from '@/lib/utils'
import { router } from '@/routes/router'
import { ROUTES } from '@/routes/routesList'
import { subsonic } from '@/service/subsonic'
import { useAppStore } from '@/store/app.store'
import { usePlayerActions, usePlayerStore } from '@/store/player.store'
import type { CoverArt } from '@/types/coverArtType'
import type { IFeaturedArtist } from '@/types/responses/artist'
import type { ISong } from '@/types/responses/song'
import { formatBitrate, formatSamplingRate } from '@/utils/audioInfo'
import { COVER_SIZE } from '@/utils/cover-size'
import { formatBytes } from '@/utils/formatBytes'
import { TABLE_ARTISTS_MAX_NUMBER } from '@/utils/multipleArtists'
import { queryKeys } from '@/utils/queryKeys'
import { ListLink } from './list-link'
import type { RowInfo } from './records'

/**
 * What stands in the rows of the tables. A row is drawn again with another
 * record while the list scrolls, so nothing here may keep something that
 * belongs to one record without its id. Plain elements only: the table itself
 * has the menus (`data-act`), the tooltips (`data-tip`) and the clicks.
 */

/** `data-act`: what the table does when it is pressed. */
type RowAct = 'play' | 'toggle' | 'more'

function RoundButton({ className, ...props }: ComponentPropsWithRef<'button'>) {
  return (
    <Button
      className="w-8 h-8 rounded-full group hover:bg-background hover:shadow-sm border-0"
      size="icon"
      variant="outline"
      {...props}
    />
  )
}

const icon =
  'opacity-70 group-hover:opacity-100 text-foreground fill-foreground transition-opacity'

/** The number; Play while the row is pointed at; the bars while it plays. */
export const NumberCell = memo(function NumberCell({
  number,
  active,
  playing,
}: {
  number?: number
} & Pick<RowInfo, 'active' | 'playing'>) {
  return (
    <div className="w-full h-full text-center text-foreground flex items-center justify-center">
      {active && !playing && (
        <div className="w-8 flex items-center">
          <RoundButton
            data-act={'toggle' satisfies RowAct}
            aria-label={i18n.t('rimelight.names.play')}
          >
            <PlayIcon className={`w-3 h-3 ${icon}`} strokeWidth={4} />
          </RoundButton>
        </div>
      )}
      {active && playing && (
        <div className="relative w-full h-full flex items-center justify-center">
          <div className="absolute opacity-100 group-hover/tablerow:opacity-0 w-8 h-8 flex items-center">
            <div className="w-8 h-8 flex items-center justify-center">
              <EqualizerBars size={18} className="mb-1" />
            </div>
          </div>
          <div className="absolute opacity-0 group-hover/tablerow:opacity-100 flex justify-center">
            <RoundButton
              data-act={'toggle' satisfies RowAct}
              aria-label={i18n.t('rimelight.names.pause')}
            >
              <PauseIcon className={`w-4 h-4 ${icon}`} strokeWidth={1} />
            </RoundButton>
          </div>
        </div>
      )}
      {!active && (
        <>
          <div className="group-hover/tablerow:hidden w-8 h-8 flex items-center justify-center">
            {number}
          </div>
          <PlayInstead />
        </>
      )}
    </div>
  )
})

/** The same in every row: never drawn again. */
const PlayInstead = memo(() => (
  <div className="hidden group-hover/tablerow:block">
    <RoundButton
      data-act={'play' satisfies RowAct}
      aria-label={i18n.t('rimelight.names.play')}
    >
      <PlayIcon className={`w-3 h-3 ${icon}`} strokeWidth={4} />
    </RoundButton>
  </div>
))

export function CoverCell({
  coverArt,
  type,
  name,
}: {
  coverArt?: string
  type: CoverArt
  name: string
}) {
  return (
    <div
      className="bg-white/5 overflow-hidden rounded-[10px] shadow aspect-square"
      style={{ height: 40, minWidth: 40, minHeight: 40 }}
    >
      <Cover
        src={
          coverArt
            ? getSimpleCoverArtUrl(coverArt, type, COVER_SIZE.row)
            : undefined
        }
        alt={name}
        of={type}
        width={40}
        height={40}
        className="aspect-square object-cover bg-center"
      />
    </div>
  )
}

export const TitleCell = memo(function TitleCell({ song }: { song: ISong }) {
  return (
    <div className="flex w-full gap-2 items-center">
      <CoverCell coverArt={song.coverArt} type="song" name={song.title} />
      <div className="flex flex-col w-full justify-center truncate">
        <span
          className="block w-fit max-w-full font-medium truncate"
          data-tip={song.title}
        >
          {song.title}
        </span>
        <div className="flex items-center truncate">
          <SongArtists song={song} />
        </div>
      </div>
    </div>
  )
})

function SongArtists({ song: { artists, artistId, artist } }: { song: ISong }) {
  if (artists && artists.length > 1)
    return (
      <div className="flex items-center w-full maskImage-marquee-fade-finished">
        <div
          className="flex items-center gap-1 max-w-full text-xs text-foreground/70"
          data-tip={artists.map(({ name }) => name).join(', ')}
        >
          {artists.map(({ id, name }, index) => (
            <div key={index} className="flex items-center">
              <SmallArtistLink id={id} name={name} />
              {index < artists.length - 1 && ','}
            </div>
          ))}
        </div>
      </div>
    )
  if (!artistId)
    return (
      <span
        className="text-xs text-foreground/70 text-nowrap"
        data-tip={artist}
      >
        {artist}
      </span>
    )
  return <SmallArtistLink id={artistId} name={artist} tip />
}

/** Closes the Lyrics/Queue drawer when an artist is opened from a row. */
function closeDrawer() {
  const { playerState, actions } = usePlayerStore.getState()
  if (playerState.mainDrawerState) actions.closeDrawer()
}

function SmallArtistLink({
  id,
  name,
  tip,
}: {
  id?: string
  name: string
  tip?: boolean
}) {
  return (
    <ListLink
      to={ROUTES.ARTIST.PAGE(id ?? '')}
      className={cn('w-fit inline-flex', !id && 'pointer-events-none')}
      data-testid="track-artist-url"
      onClick={closeDrawer}
    >
      <span
        className={cn(
          'text-xs text-foreground/70 text-nowrap',
          id && 'hover:underline hover:text-foreground',
        )}
        data-tip={tip ? name : undefined}
      >
        {name}
      </span>
    </ListLink>
  )
}

/** `data-no-menu`: a right-click here opens no menu. */
export const AlbumCell = memo(function AlbumCell({
  id,
  name,
}: {
  id: string
  name: string
}) {
  return (
    <ListLink
      to={ROUTES.ALBUM.PAGE(id)}
      className="hover:underline truncate text-foreground/70 hover:text-foreground"
      data-tip={name}
      data-no-menu
    >
      {name}
    </ListLink>
  )
})

export const ArtistCell = memo(function ArtistCell({ song }: { song: ISong }) {
  const { artist, artistId, artists } = song
  if (artists && artists.length > 1) return <ArtistLinks artists={artists} />
  if (!artistId) return artist
  return <ArtistLink id={artistId}>{artist}</ArtistLink>
})

function ArtistLink({
  id,
  title,
  children,
}: {
  id?: string
  title?: string
  children: string
}) {
  return (
    <ListLink
      to={ROUTES.ARTIST.PAGE(id ?? '')}
      className={cn('truncate', id ? 'hover:underline' : 'pointer-events-none')}
      title={title}
      data-no-menu
    >
      {children}
    </ListLink>
  )
}

function ArtistLinks({ artists }: { artists: IFeaturedArtist[] }) {
  return (
    <div className="flex items-center truncate">
      {artists.slice(0, TABLE_ARTISTS_MAX_NUMBER).map(({ id, name }, index) => (
        <div
          key={index}
          className={clsx('flex items-center', index > 0 && 'truncate')}
        >
          <ArtistLink id={id} title={index > 0 ? name : undefined}>
            {name}
          </ArtistLink>
          {index < artists.length - 1 && <Dot />}
        </div>
      ))}
      {artists.length > TABLE_ARTISTS_MAX_NUMBER && <span>...</span>}
    </div>
  )
}

/** Its tooltip is `QualityTip`: `data-tip-of="quality"`. */
export const QualityCell = memo(({ suffix }: { suffix?: string }) =>
  suffix ? (
    <button
      type="button"
      className="cursor-default flex"
      data-tip-of="quality"
      data-state="closed"
    >
      <Badge variant="secondary">{suffix.toUpperCase()}</Badge>
    </button>
  ) : null,
)

export function QualityTip({ song }: { song: ISong }) {
  return [
    [i18n.t('table.columns.quality'), song.suffix.toUpperCase()],
    [i18n.t('table.columns.bitrate'), formatBitrate(song.bitRate)],
    [
      i18n.t('table.columns.samplingRate'),
      formatSamplingRate(song.samplingRate),
    ],
    [i18n.t('table.columns.size'), formatBytes(song.size ?? 0)],
  ].map(([label, value]) => (
    <div
      key={label}
      className="flex items-center justify-between w-full p-2 gap-6 text-sm"
    >
      <p className="text-muted-foreground">{label}</p>
      <span className="font-medium">{value}</span>
    </div>
  ))
}

/** Opens the row's menu; the table has it (row-menus.tsx). */
export const MoreCell = memo(() => (
  <Button
    variant="ghost"
    size="icon"
    data-act={'more' satisfies RowAct}
    aria-label={i18n.t('rimelight.names.more')}
    aria-haspopup="menu"
    aria-expanded={false}
    data-state="closed"
    className={clsx(
      'outline-none focus-visible:ring-0 focus-visible:ring-transparent ring-0 ring-offset-transparent',
      'w-8 h-8 p-1 rounded-full hover:bg-background/80',
      'data-[state=open]:bg-accent data-[state=open]:opacity-100',
      'opacity-0 group-hover/tablerow:opacity-100 transition-opacity',
    )}
  >
    <EllipsisVertical className="w-4 h-4" />
  </Button>
))

/** How long the heart takes to pop (index.css, cp-heart-pop). */

/** What a press on the heart changed, until the list itself says so. */
type Pressed = { id: string; from: boolean; to: boolean; pop: boolean }

export const LikeCell = memo(function LikeCell({
  type,
  id,
  starred,
  active = false,
  playerStarred = false,
}: {
  type: 'song' | 'artist'
  id: string
  starred: boolean
  /** The song in the player knows best whether it is a favorite. */
  active?: boolean
  playerStarred?: boolean
}) {
  const { starSongInQueue } = usePlayerActions()
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const mine = pressed?.id === id && pressed.from === starred ? pressed : null
  const now = active ? playerStarred : (mine?.to ?? starred)

  // The row may show another record by the time the server answers.
  const shown = useRef(id)
  shown.current = id
  const press = useRef(0)

  async function toggle() {
    const to = !now
    const turn = ++press.current
    setPressed((p) => p && { ...p, pop: false })
    const saved = await subsonic.star.handleStarItem({ id, starred: now })
    if (!saved) return
    if (type === 'song') starSongInQueue(id, to)
    if (router.state.location.pathname === ROUTES.FAVORITES.PAGE)
      queryClient.invalidateQueries({ queryKey: [queryKeys.favorites.songs] })
    if (turn !== press.current || shown.current !== id) return
    const pop = to && !motionReduced()
    setPressed({ id, from: starred, to, pop })
    if (pop)
      window.setTimeout(() => {
        if (turn === press.current) setPressed((p) => p && { ...p, pop: false })
      }, times.pop)
  }

  return (
    <Button
      variant="ghost"
      aria-label={i18n.t('rimelight.names.favorite')}
      aria-pressed={now}
      className={clsx(
        'w-8 h-8 p-1 rounded-full transition-opacity hover:bg-background/80',
        !now && 'opacity-0 group-hover/tablerow:opacity-100',
      )}
      onClick={(e) => {
        e.stopPropagation()
        toggle()
      }}
    >
      <Heart
        className={clsx(
          'w-4 h-4',
          now && 'text-red-500 fill-red-500',
          mine?.pop && 'cp-heart-pop',
        )}
        strokeWidth={2}
      />
    </Button>
  )
})

export const SongActionsCell = memo(function SongActionsCell({
  song,
  row,
}: {
  song: ISong
  row: RowInfo
}) {
  const hideFavorites = useAppStore((s) => s.pages.hideFavoritesSection)
  return (
    <div className="flex gap-1 items-center">
      <MoreCell />
      {!hideFavorites && (
        <LikeCell
          type="song"
          id={song.id}
          starred={typeof song.starred === 'string'}
          active={row.active}
          playerStarred={row.starred}
        />
      )}
    </div>
  )
})
