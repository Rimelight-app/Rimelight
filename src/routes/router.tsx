import { createHashRouter } from 'react-router-dom'

import {
  AlbumFallback,
  AlbumsFallback,
} from '@/app/components/fallbacks/album-fallbacks'
import { ArtistsFallback } from '@/app/components/fallbacks/artists.tsx'
import {
  GenreFallback,
  GenresFallback,
} from '@/app/components/fallbacks/genre-fallbacks'
import { HomeFallback } from '@/app/components/fallbacks/home-fallbacks'
import { PlaylistFallback } from '@/app/components/fallbacks/playlist-fallbacks'
import {
  InfinitySongListFallback,
  SongListFallback,
} from '@/app/components/fallbacks/song-fallbacks'
import { albumsLoader } from '@/routes/loaders/albumsLoader'
import { loginLoader } from '@/routes/loginLoader'
import { page } from '@/routes/page'
import { protectedLoader } from '@/routes/protectedLoader'
import { ROUTES } from '@/routes/routesList'

const StatsPage = page(() => import('@/app/pages/insights/stats'))
const NowPlayingPage = page(() => import('@/app/pages/insights/now-playing'))
const SearchPage = page(() => import('@/app/pages/insights/search'))
const BaseLayout = page(() => import('@/app/layout/base'))
const Album = page(() => import('@/app/pages/albums/album'), <AlbumFallback />)
const AlbumsList = page(
  () => import('@/app/pages/albums/list'),
  <AlbumsFallback />,
)
const Artist = page(
  () => import('@/app/pages/artists/artist'),
  <AlbumFallback />,
)
const ArtistsList = page(
  () => import('@/app/pages/artists/list'),
  <ArtistsFallback />,
)
const ErrorPage = page(() => import('@/app/pages/error-page'))
const Favorites = page(
  () => import('@/app/pages/favorites/songlist'),
  <InfinitySongListFallback />,
)
const Login = page(() => import('@/app/pages/login'))
const PlaylistsPage = page(
  () => import('@/app/pages/playlists/list'),
  <SongListFallback />,
)
const Playlist = page(
  () => import('@/app/pages/playlists/playlist'),
  <PlaylistFallback />,
)
const SongList = page(
  () => import('@/app/pages/songs/songlist'),
  <InfinitySongListFallback />,
)
const Home = page(() => import('@/app/pages/home'), <HomeFallback />)
const GenresList = page(
  () => import('@/app/pages/genres/list'),
  <GenresFallback />,
)
const GenrePage = page(
  () => import('@/app/pages/genres/genre'),
  <GenreFallback />,
)

export const router = createHashRouter([
  {
    path: ROUTES.LIBRARY.HOME,
    element: <BaseLayout />,
    loader: protectedLoader,
    children: [
      {
        id: 'stats',
        path: ROUTES.STATS,
        errorElement: <ErrorPage />,
        element: <StatsPage />,
      },
      {
        id: 'search',
        path: ROUTES.SEARCH,
        errorElement: <ErrorPage />,
        element: <SearchPage />,
      },
      {
        id: 'now-playing',
        path: ROUTES.NOW_PLAYING,
        errorElement: <ErrorPage />,
        element: <NowPlayingPage />,
      },
      {
        id: 'home',
        path: ROUTES.LIBRARY.HOME,
        errorElement: <ErrorPage />,
        element: <Home />,
      },
      {
        id: 'artists',
        path: ROUTES.LIBRARY.ARTISTS,
        errorElement: <ErrorPage />,
        element: <ArtistsList />,
      },
      {
        id: 'songs',
        path: ROUTES.LIBRARY.SONGS,
        errorElement: <ErrorPage />,
        element: <SongList />,
      },
      {
        id: 'albums',
        path: ROUTES.LIBRARY.ALBUMS,
        loader: albumsLoader,
        errorElement: <ErrorPage />,
        element: <AlbumsList />,
      },
      {
        id: 'favorites',
        path: ROUTES.LIBRARY.FAVORITES,
        errorElement: <ErrorPage />,
        element: <Favorites />,
      },
      {
        id: 'playlists',
        path: ROUTES.LIBRARY.PLAYLISTS,
        errorElement: <ErrorPage />,
        element: <PlaylistsPage />,
      },
      {
        id: 'genres',
        path: ROUTES.LIBRARY.GENRES,
        errorElement: <ErrorPage />,
        element: <GenresList />,
      },
      {
        id: 'genre',
        path: ROUTES.GENRE.PATH,
        errorElement: <ErrorPage />,
        element: <GenrePage />,
      },
      {
        id: 'artist',
        path: ROUTES.ARTIST.PATH,
        errorElement: <ErrorPage />,
        element: <Artist />,
      },
      {
        id: 'album',
        path: ROUTES.ALBUM.PATH,
        errorElement: <ErrorPage />,
        element: <Album />,
      },
      {
        id: 'playlist',
        path: ROUTES.PLAYLIST.PATH,
        errorElement: <ErrorPage />,
        element: <Playlist />,
      },
      {
        id: 'error',
        path: '*',
        element: <ErrorPage />,
      },
    ],
  },
  {
    id: 'login',
    path: ROUTES.SERVER_CONFIG,
    loader: loginLoader,
    element: <Login />,
  },
])
