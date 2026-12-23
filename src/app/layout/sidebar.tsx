import { ROUTES } from '@/routes/routesList'

/** The pages of the library, for the command menu's "Go to page". */
export enum SidebarItems {
  Home = 'home',
  Artists = 'artists',
  Songs = 'songs',
  Albums = 'albums',
  Genres = 'genres',
  Favorites = 'favorites',
  Playlists = 'playlists',
}

const page = (id: SidebarItems, route: string) => ({
  id,
  title: `sidebar.${id}`,
  route,
})

export const mainNavItems = [page(SidebarItems.Home, ROUTES.LIBRARY.HOME)]

export const libraryItems = [
  page(SidebarItems.Artists, ROUTES.LIBRARY.ARTISTS),
  page(SidebarItems.Songs, ROUTES.LIBRARY.SONGS),
  page(SidebarItems.Albums, ROUTES.LIBRARY.ALBUMS),
  page(SidebarItems.Genres, ROUTES.LIBRARY.GENRES),
  page(SidebarItems.Favorites, ROUTES.LIBRARY.FAVORITES),
  page(SidebarItems.Playlists, ROUTES.LIBRARY.PLAYLISTS),
]
