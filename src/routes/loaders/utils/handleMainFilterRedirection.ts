import { redirect } from 'react-router-dom'
import { ROUTES } from '@/routes/routesList'
import { AlbumListType } from '@/types/responses/album'
import {
  AlbumsFilters,
  AlbumsSearchParams,
  PersistedAlbumListKeys,
} from '@/utils/albumsFilter'

export function handleMainFilterRedirection(searchParams: URLSearchParams) {
  const savedFilter = localStorage.getItem(
    PersistedAlbumListKeys.MainFilter,
  ) as AlbumListType | null

  const hasMainFilter = searchParams.has(AlbumsSearchParams.MainFilter)

  if (savedFilter && !hasMainFilter) {
    return redirect(ROUTES.ALBUMS.GENERIC(savedFilter))
  }

  // Nothing saved yet: the address still says which filter it shows (0.7.5).
  // Without it, Back from the first filter ever chosen came back to that new
  // filter, not to the one before it.
  if (!savedFilter && searchParams.size === 0) {
    return redirect(ROUTES.ALBUMS.GENERIC(AlbumsFilters.RecentlyAdded))
  }

  return null
}
