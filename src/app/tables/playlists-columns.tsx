import { ClockIcon, Eye, EyeOff } from 'lucide-react'
import { CoverCell, MoreCell, NumberCell } from '@/app/components/list/cells'
import { ListLink } from '@/app/components/list/list-link'
import { byNumber, byText, type Column } from '@/app/components/list/records'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import i18n from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { Playlist } from '@/types/responses/playlist'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import { fmtInt } from '@/utils/numbers'

export const playlistColumns: Column<Playlist>[] = [
  {
    id: 'index',
    style: { width: 48, minWidth: '48px' },
    header: <div className="w-full text-center">#</div>,
    cell: (_, { index, active, playing }) => (
      <NumberCell number={index + 1} active={active} playing={playing} />
    ),
  },
  {
    id: 'name',
    style: { flex: 1, minWidth: 250 },
    header: i18n.t('table.columns.name'),
    sort: byText((playlist) => playlist.name),
    text: (playlist) => playlist.name,
    cell: ({ id, name, coverArt }) => (
      <div className="flex gap-2 items-center w-full">
        <CoverCell coverArt={coverArt} type="playlist" name={name} />
        <div className="flex flex-col max-w-full justify-center truncate">
          <ListLink
            to={ROUTES.PLAYLIST.PAGE(id)}
            className="hover:underline truncate"
          >
            {name}
          </ListLink>
        </div>
      </div>
    ),
  },
  {
    id: 'comment',
    style: { width: '25%', maxWidth: '25%', marginRight: '1rem' },
    className: 'hidden 2xl:flex',
    header: i18n.t('table.columns.comment'),
    cell: ({ comment }) => (
      <div className="text-muted-foreground w-full truncate">
        <p className="truncate">{comment}</p>
      </div>
    ),
  },
  {
    id: 'songCount',
    style: { width: 190, maxWidth: 190 },
    header: i18n.t('table.columns.songCount'),
    sort: byNumber((playlist) => playlist.songCount),
    cell: (playlist) => fmtInt(playlist.songCount),
  },
  {
    id: 'duration',
    style: { width: 100, maxWidth: 100 },
    header: (
      <SimpleTooltip text={i18n.t('table.columns.duration')}>
        <ClockIcon
          role="img"
          className="w-4 h-4"
          aria-label={i18n.t('table.columns.duration')}
        />
      </SimpleTooltip>
    ),
    cell: (playlist) => convertSecondsToTime(playlist.duration ?? 0),
  },
  {
    id: 'public',
    style: { width: 100, maxWidth: 100 },
    header: i18n.t('table.columns.public'),
    cell: (playlist) =>
      playlist.public ? (
        <Eye className="w-5 h-5 text-foreground" />
      ) : (
        <EyeOff className="w-5 h-5 text-muted-foreground opacity-70" />
      ),
  },
  {
    id: 'actions',
    style: { width: 48, maxWidth: 48 },
    cell: () => <MoreCell />,
  },
]
