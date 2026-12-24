import { CoverCell, LikeCell, NumberCell } from '@/app/components/list/cells'
import { ListLink } from '@/app/components/list/list-link'
import { byNumber, byText, type Column } from '@/app/components/list/records'
import i18n from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { ISimilarArtist } from '@/types/responses/artist'

export function artistsColumns({
  hideFavorites,
}: {
  hideFavorites: boolean
}): Column<ISimilarArtist>[] {
  return [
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
      style: { flex: 1, minWidth: 100 },
      header: i18n.t('table.columns.name'),
      sort: byText((artist) => artist.name),
      text: (artist) => artist.name,
      cell: ({ id, name, coverArt }) => (
        <div className="flex gap-2 items-center min-w-[200px] 2xl:min-w-[350px]">
          <CoverCell coverArt={coverArt} type="artist" name={name} />
          <div className="flex flex-col justify-center items-center">
            <ListLink
              to={ROUTES.ARTIST.PAGE(id)}
              className="hover:underline flex w-fit"
            >
              <p>{name}</p>
            </ListLink>
          </div>
        </div>
      ),
    },
    {
      id: 'albumCount',
      style: { width: '15%', maxWidth: '15%' },
      header: i18n.t('table.columns.albumCount'),
      sort: byNumber((artist) => artist.albumCount),
      cell: (artist) => artist.albumCount,
    },
    {
      id: 'starred',
      style: { width: 48, maxWidth: 48 },
      cell: ({ id, starred }) =>
        hideFavorites ? null : (
          <LikeCell
            type="artist"
            id={id}
            starred={typeof starred === 'string'}
          />
        ),
    },
  ]
}
