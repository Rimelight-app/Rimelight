import { useQuery } from '@tanstack/react-query'
import { memo, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShadowHeader } from '@/app/components/album/shadow-header'
import { SongListFallback } from '@/app/components/fallbacks/song-fallbacks'
import { HeaderTitle } from '@/app/components/header-title'
import { Table } from '@/app/components/list/table'
import ListWrapper from '@/app/components/list-wrapper'
import { LoadProblem } from '@/app/components/load-problem'
import { genreColumns } from '@/app/tables/genres-columns'
import { useTranslation } from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { subsonic } from '@/service/subsonic'
import { queryKeys } from '@/utils/queryKeys'

const MemoShadowHeader = memo(ShadowHeader)
const MemoHeaderTitle = memo(HeaderTitle)

export default function GenresList() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const {
    data: genres,
    error,
    isFetching,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: [queryKeys.genre.all],
    queryFn: subsonic.genres.get,
  })

  const filteredGenres = useMemo(
    () =>
      (genres ?? [])
        .filter((genre) => genre.albumCount >= 2)
        .sort((a, b) => b.songCount - a.songCount),
    [genres],
  )

  if (isLoading) return <SongListFallback />
  if (!genres)
    return error ? (
      <LoadProblem
        className="py-32"
        title={t('rimelight.pageFailed.genres')}
        error={error}
        busy={isFetching}
        onRetry={() => refetch()}
      />
    ) : null

  return (
    <div className="w-full h-full">
      <MemoShadowHeader>
        <MemoHeaderTitle
          title={t('sidebar.genres')}
          count={filteredGenres.length}
        />
      </MemoShadowHeader>

      <ListWrapper>
        <Table
          kind="genre"
          columns={genreColumns}
          data={filteredGenres}
          paged
          searchIn="value"
          onOpen={(genre) => navigate(ROUTES.GENRE.PAGE(genre.value))}
        />
      </ListWrapper>
    </div>
  )
}
