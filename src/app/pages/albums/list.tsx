import { useLocation, useSearchParams } from 'react-router-dom'
import { AlbumGridCard } from '@/app/components/albums/album-grid-card'
import { EmptyAlbums } from '@/app/components/albums/empty-page'
import { AlbumsHeader } from '@/app/components/albums/header'
import { AlbumsFallback } from '@/app/components/fallbacks/album-fallbacks'
import { GridViewWrapper } from '@/app/components/grid-view-wrapper'
import ListWrapper from '@/app/components/list-wrapper'
import {
  editPageSearch,
  LoadProblem,
  NothingHere,
} from '@/app/components/load-problem'
import { Button } from '@/app/components/ui/button'
import { useTranslation } from '@/i18n'
import {
  AlbumsFilters,
  AlbumsSearchParams,
  PersistedAlbumListKeys,
} from '@/utils/albumsFilter'
import { FROM_TOP } from '@/utils/view-memory'
import { useAlbumsListModel } from './list.model'

export default function AlbumsList() {
  const { t } = useTranslation()
  const { key: entry } = useLocation()
  const [, setSearchParams] = useSearchParams()
  const {
    isLoading,
    isFetching,
    isEmpty,
    albums,
    albumsCount,
    error,
    retry,
    moreFailed,
    more,
    why,
    query,
  } = useAlbumsListModel()

  if (isLoading) return <AlbumsFallback />

  // The first page failed: not the same as an empty library (0.7.5).
  if (isEmpty && error)
    return (
      <div className="w-full h-full">
        <AlbumsHeader albumCount={0} />
        <LoadProblem
          className="py-24"
          title={t('rimelight.albums.failed')}
          error={error}
          busy={isFetching}
          onRetry={() => retry()}
        />
      </div>
    )

  if (isEmpty && why !== 'library')
    return (
      <div className="w-full h-full">
        <AlbumsHeader albumCount={0} />
        {why === 'search' ? (
          <NothingHere title={t('rimelight.search.none', { query })}>
            <Button size="sm" className="rounded-full" onClick={editPageSearch}>
              {t('rimelight.albums.editSearch')}
            </Button>
          </NothingHere>
        ) : (
          <NothingHere
            title={t('rimelight.albums.none')}
            text={t('rimelight.albums.noneText')}
          >
            <Button
              size="sm"
              className="rounded-full"
              onClick={() => {
                const all = AlbumsFilters.RecentlyAdded
                localStorage.setItem(PersistedAlbumListKeys.MainFilter, all)
                setSearchParams(
                  { [AlbumsSearchParams.MainFilter]: all },
                  FROM_TOP,
                )
              }}
            >
              {t('rimelight.albums.clear')}
            </Button>
          </NothingHere>
        )}
      </div>
    )
  if (isEmpty) return <EmptyAlbums />

  return (
    <div className="w-full h-full">
      <AlbumsHeader albumCount={albumsCount} />

      <ListWrapper className="px-0">
        {/* One grid per history entry: each has its own place. */}
        <GridViewWrapper
          key={entry}
          list={albums}
          data-testid="albums-grid"
          type="albums"
          more={more}
        >
          {(album) => <AlbumGridCard album={album} />}
        </GridViewWrapper>
        {moreFailed && (
          <LoadProblem
            className="py-8"
            title={t('rimelight.albums.moreFailed')}
            error={error}
            busy={isFetching}
            onRetry={() => retry()}
          />
        )}
      </ListWrapper>
    </div>
  )
}
