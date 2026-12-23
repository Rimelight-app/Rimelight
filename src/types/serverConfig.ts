import { SettingsOptions } from '@/app/components/settings/options'
import type { SignIn } from '@/service/sign-in'

/**
 * The only way to sign in since 0.8.0: a token (utils/salt.ts). Still saved,
 * as 0.7.5 did, so going back to an older version keeps the sign-in.
 */
export const TOKEN_SIGN_IN = 1

export interface IServerConfig {
  url: string
  username: string
  password: string
  protocolVersion?: string
  serverType?: string
  extensionsSupported?: Record<string, number[]>
}

export type PageViewType = 'grid' | 'table'

interface IAppPages {
  showInfoPanel: boolean
  toggleShowInfoPanel: () => void
  hideArtistsSection: boolean
  setHideArtistsSection: (value: boolean) => void
  hideSongsSection: boolean
  setHideSongsSection: (value: boolean) => void
  hideAlbumsSection: boolean
  setHideAlbumsSection: (value: boolean) => void
  hideGenresSection: boolean
  setHideGenresSection: (value: boolean) => void
  hideFavoritesSection: boolean
  setHideFavoritesSection: (value: boolean) => void
  hidePlaylistsSection: boolean
  setHidePlaylistsSection: (value: boolean) => void
  artistsPageViewType: PageViewType
  setArtistsPageViewType: (type: PageViewType) => void
  lyricsCacheEnabled: boolean
  setLyricsCacheEnabled: (value: boolean) => void
  mediaCacheEnabled: boolean
  setMediaCacheEnabled: (value: boolean) => void
  isAllSectionsHidden: () => boolean
  homeAutoScrollEnabled: boolean
  setHomeAutoScrollEnabled: (value: boolean) => void
  homeLoopEnabled: boolean
  setHomeLoopEnabled: (value: boolean) => void
}

export interface IAppData extends IServerConfig {
  authType: number | null
  isServerConfigured: boolean
  osType: string
  logoutDialogState: boolean
  songCount: number | null
}

export interface IAppActions {
  setOsType: (value: string) => void
  setUrl: (value: string) => void
  setUsername: (value: string) => void
  setPassword: (value: string) => void
  saveConfig: (data: IServerConfig) => Promise<SignIn>
  removeConfig: () => void
  setLogoutDialogState: (value: boolean) => void
}

export interface IAppCommand {
  open: boolean
  setOpen: (value: boolean) => void
}

export interface IAppUpdate {
  openDialog: boolean
  setOpenDialog: (value: boolean) => void
  remindOnNextBoot: boolean
  setRemindOnNextBoot: (value: boolean) => void
}

interface IAppSettings {
  openDialog: boolean
  setOpenDialog: (value: boolean) => void
  currentPage: SettingsOptions
  setCurrentPage: (page: SettingsOptions) => void
}

interface IAppArtworkScreens {
  album: boolean
  setAlbum: (value: boolean) => void
  fullscreen: boolean
  setFullscreen: (value: boolean) => void
  playerBar: boolean
  setPlayerBar: (value: boolean) => void
  /**
   * The old Queue switch. No screen uses it (the queue panel has no cover);
   * kept so settings saved by older versions still load.
   */
  drawer: boolean
  setDrawer: (value: boolean) => void
}

interface IAppArtwork {
  enabled: boolean
  setEnabled: (value: boolean) => void
  customUrlEnabled: boolean
  setCustomUrlEnabled: (value: boolean) => void
  baseUrl: string
  setBaseUrl: (value: string) => void
  screens: IAppArtworkScreens
}

// When changing the desktop data types
// You have to update the electron one.
// Located at -> electron > main > core > settings.ts
interface IDesktop {
  data: {
    minimizeToTray: boolean
  }
  actions: {
    setMinimizeToTray: (value: boolean) => void
  }
}

export interface IAppContext {
  data: IAppData
  artwork: IAppArtwork
  pages: IAppPages
  desktop: IDesktop
  command: IAppCommand
  actions: IAppActions
  update: IAppUpdate
  settings: IAppSettings
}
