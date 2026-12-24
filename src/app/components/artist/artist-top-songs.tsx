import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Table } from '@/app/components/list/table'
import { songColumns } from '@/app/tables/songs-columns'
import { useTranslation } from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { usePlayerActions } from '@/store/player.store'
import { IArtist } from '@/types/responses/artist'
import { ISong } from '@/types/responses/song'

const COLUMNS = [
  'index',
  'title',
  'album',
  'year',
  'duration',
  'playCount',
  'played',
  'contentType',
  'select',
]

interface TopSongsProps {
  topSongs: ISong[]
  artist: IArtist
}

export default function ArtistTopSongs({ topSongs, artist }: TopSongsProps) {
  const { t } = useTranslation()
  const { setSongList } = usePlayerActions()
  const topTenSongs = useMemo(() => topSongs.slice(0, 10), [topSongs])
  const { id, name } = artist

  return (
    <div className="w-full mb-4">
      <div className="flex items-center justify-between mb-4">
        <h3 className="scroll-m-20 text-2xl font-semibold tracking-tight">
          {t('artist.topSongs')}
        </h3>

        <Link
          to={ROUTES.SONGS.ARTIST_TRACKS(id, name)}
          className="h-full"
          data-testid="view-all-tracks-link"
        >
          <p className="leading-7 text-sm truncate hover:underline text-muted-foreground hover:text-primary">
            {t('generic.viewAll')}
          </p>
        </Link>
      </div>

      <Table
        columns={songColumns}
        show={COLUMNS}
        data={topTenSongs}
        onPlay={(place) => setSongList(topTenSongs, place)}
      />
    </div>
  )
}
