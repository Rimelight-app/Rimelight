import { ClockIcon, HeartIcon } from 'lucide-react'
import {
  AlbumCell,
  ArtistCell,
  NumberCell,
  QualityCell,
  SongActionsCell,
  TitleCell,
} from '@/app/components/list/cells'
import { byNumber, byText, type Column } from '@/app/components/list/records'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import i18n from '@/i18n'
import { useAppStore } from '@/store/app.store'
import { ISong } from '@/types/responses/song'
import { formatBitrate } from '@/utils/audioInfo'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import dateTime from '@/utils/dateTime'

const NumberTitle = <div className="w-full text-center">#</div>

/** Songs and Favorites. */
export const LIBRARY_COLUMNS = [
  'index',
  'title',
  'album',
  'duration',
  'playCount',
  'played',
  'contentType',
  'select',
]

export const songColumns: Column<ISong>[] = [
  {
    id: 'index',
    style: { width: 48, minWidth: '48px' },
    header: NumberTitle,
    cell: (_, { index, active, playing }) => (
      <NumberCell number={index + 1} active={active} playing={playing} />
    ),
  },
  {
    id: 'trackNumber',
    style: { width: 48, minWidth: '48px' },
    header: NumberTitle,
    cell: ({ track }, { active, playing }) => (
      <NumberCell number={track} active={active} playing={playing} />
    ),
  },
  {
    id: 'title',
    style: { flex: 1, minWidth: 250 },
    header: i18n.t('table.columns.title'),
    sort: byText((song) => song.title),
    text: (song) => song.title,
    cell: (song) => <TitleCell song={song} />,
  },
  {
    id: 'artist',
    style: { width: '20%', maxWidth: '20%' },
    header: i18n.t('table.columns.artist'),
    sort: byText((song) => song.artist),
    cell: (song) => <ArtistCell song={song} />,
  },
  {
    id: 'album',
    style: { width: '24%', minWidth: '14%', maxWidth: '24%' },
    className: 'hidden lg:flex',
    header: i18n.t('table.columns.album'),
    sort: byText((song) => song.album),
    cell: (song) => <AlbumCell id={song.albumId} name={song.album} />,
  },
  {
    id: 'year',
    style: { width: 80, maxWidth: 80 },
    header: i18n.t('table.columns.year'),
    cell: (song) => song.year,
  },
  {
    id: 'duration',
    style: { width: 80, maxWidth: 80 },
    header: (
      <SimpleTooltip text={i18n.t('table.columns.duration')}>
        <ClockIcon
          role="img"
          className="w-4 h-4"
          aria-label={i18n.t('table.columns.duration')}
        />
      </SimpleTooltip>
    ),
    sort: byNumber((song) => song.duration),
    cell: (song) => convertSecondsToTime(song.duration ?? 0),
  },
  {
    id: 'playCount',
    style: { width: 140, maxWidth: 140 },
    className: 'hidden lg:flex',
    header: i18n.t('table.columns.plays'),
    sort: byNumber((song) => song.playCount, -1),
    cell: (song) => song.playCount ?? '',
  },
  {
    id: 'played',
    style: { width: 180, maxWidth: 180 },
    className: 'hidden 2xl:flex',
    header: i18n.t('table.columns.lastPlayed'),
    cell: ({ played }) =>
      played
        ? i18n.t('table.lastPlayed', {
            date: dateTime().from(dateTime(played), true),
          })
        : '',
  },
  {
    id: 'bpm',
    style: { width: 80, maxWidth: 80 },
    header: i18n.t('table.columns.bpm'),
    cell: (song) => song.bpm,
  },
  {
    id: 'bitRate',
    style: { width: 140, maxWidth: 140 },
    className: 'hidden 2xl:flex',
    header: i18n.t('table.columns.bitrate'),
    cell: (song) => formatBitrate(song.bitRate),
  },
  {
    id: 'contentType',
    style: { width: 100, maxWidth: 110 },
    className: 'hidden 2xl:flex',
    header: i18n.t('table.columns.quality'),
    cell: (song) => <QualityCell suffix={song.suffix} />,
  },
  {
    id: 'select',
    style: { width: 120, maxWidth: 120, justifyContent: 'end' },
    header: <FavoritesTitle />,
    cell: (song, row) => <SongActionsCell song={song} row={row} />,
  },
]

function FavoritesTitle() {
  // One flag, not the whole app store (0.7.4).
  const hidden = useAppStore((state) => state.pages.hideFavoritesSection)
  if (hidden) return null
  return (
    <SimpleTooltip text={i18n.t('table.columns.favorite')}>
      <HeartIcon className="w-4 h-4 mr-2" />
    </SimpleTooltip>
  )
}
