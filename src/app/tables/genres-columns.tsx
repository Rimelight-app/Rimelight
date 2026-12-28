import { ListLink } from '@/app/components/list/list-link'
import { byNumber, byText, type Column } from '@/app/components/list/records'
import i18n from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { Genre } from '@/types/responses/genre'
import { fmtInt } from '@/utils/numbers'

export const genreColumns: Column<Genre>[] = [
  {
    id: 'value',
    style: { flex: 1, minWidth: 100 },
    header: i18n.t('table.columns.name'),
    headerClassName: 'px-2',
    sort: byText((genre) => genre.value),
    text: (genre) => genre.value,
    cell: ({ value }) => (
      <ListLink
        to={ROUTES.GENRE.PAGE(value)}
        className="hover:underline font-medium p-2"
      >
        {value}
      </ListLink>
    ),
  },
  {
    id: 'albumCount',
    style: { width: '20%', maxWidth: '20%' },
    header: i18n.t('table.columns.albumCount'),
    sort: byNumber((genre) => genre.albumCount),
    cell: (genre) => fmtInt(genre.albumCount),
  },
  {
    id: 'songCount',
    style: { width: '20%', maxWidth: '20%' },
    header: i18n.t('table.columns.songCount'),
    sort: byNumber((genre) => genre.songCount),
    cell: (genre) => fmtInt(genre.songCount),
  },
]
