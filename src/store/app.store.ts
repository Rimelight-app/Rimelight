import merge from 'lodash/merge'
import omit from 'lodash/omit'
import pick from 'lodash/pick'
import { devtools, persist, subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'
import { checkSignIn } from '@/service/sign-in'
import { signInStorage } from '@/store/sign-ins'
import { IAppContext, IServerConfig, TOKEN_SIGN_IN } from '@/types/serverConfig'
import { isDesktop } from '@/utils/desktop'
import { logger } from '@/utils/logger'
import { tokenFromEncodedPassword } from '@/utils/salt'

const defaultArtworkServiceUrl = 'https://artwork.m8tec.top'

export const useAppStore = createWithEqualityFn<IAppContext>()(
  subscribeWithSelector(
    persist(
      devtools(
        immer((set, get) => ({
          data: {
            isServerConfigured: false,
            osType: '',
            url: '',
            username: '',
            password: '',
            authType: TOKEN_SIGN_IN,
            protocolVersion: '1.16.0',
            serverType: 'navidrome',
            logoutDialogState: false,
          },
          artwork: {
            enabled: false,
            setEnabled: (value) => {
              set((state) => {
                state.artwork.enabled = value
              })
            },
            customUrlEnabled: false,
            setCustomUrlEnabled: (value) => {
              set((state) => {
                state.artwork.customUrlEnabled = value
              })
            },
            baseUrl: defaultArtworkServiceUrl,
            setBaseUrl: (value) => {
              set((state) => {
                state.artwork.baseUrl = value
              })
            },
            screens: {
              album: true,
              setAlbum: (value) => {
                set((state) => {
                  state.artwork.screens.album = value
                })
              },
              fullscreen: true,
              setFullscreen: (value) => {
                set((state) => {
                  state.artwork.screens.fullscreen = value
                })
              },
              playerBar: true,
              setPlayerBar: (value) => {
                set((state) => {
                  state.artwork.screens.playerBar = value
                })
              },
              drawer: true,
              setDrawer: (value) => {
                set((state) => {
                  state.artwork.screens.drawer = value
                })
              },
            },
          },
          pages: {
            showInfoPanel: true,
            toggleShowInfoPanel: () => {
              const { showInfoPanel } = get().pages

              set((state) => {
                state.pages.showInfoPanel = !showInfoPanel
              })
            },
            hideArtistsSection: false,
            setHideArtistsSection: (value) => {
              set((state) => {
                state.pages.hideArtistsSection = value
              })
            },
            hideSongsSection: false,
            setHideSongsSection: (value) => {
              set((state) => {
                state.pages.hideSongsSection = value
              })
            },
            hideAlbumsSection: false,
            setHideAlbumsSection: (value) => {
              set((state) => {
                state.pages.hideAlbumsSection = value
              })
            },
            hideGenresSection: false,
            setHideGenresSection: (value) => {
              set((state) => {
                state.pages.hideGenresSection = value
              })
            },
            hideFavoritesSection: false,
            setHideFavoritesSection: (value) => {
              set((state) => {
                state.pages.hideFavoritesSection = value
              })
            },
            hidePlaylistsSection: false,
            setHidePlaylistsSection: (value) => {
              set((state) => {
                state.pages.hidePlaylistsSection = value
              })
            },
            artistsPageViewType: 'table',
            setArtistsPageViewType: (type) => {
              set((state) => {
                state.pages.artistsPageViewType = type
              })
            },
            lyricsCacheEnabled: true,
            setLyricsCacheEnabled: (value) => {
              set((state) => {
                state.pages.lyricsCacheEnabled = value
              })
            },
            mediaCacheEnabled: true,
            setMediaCacheEnabled: (value) => {
              set((state) => {
                state.pages.mediaCacheEnabled = value
              })
            },
            isAllSectionsHidden: () => {
              const {
                hideArtistsSection,
                hideSongsSection,
                hideAlbumsSection,
                hideGenresSection,
                hideFavoritesSection,
                hidePlaylistsSection,
              } = get().pages

              return (
                hideArtistsSection &&
                hideSongsSection &&
                hideAlbumsSection &&
                hideGenresSection &&
                hideFavoritesSection &&
                hidePlaylistsSection
              )
            },
            homeAutoScrollEnabled: true,
            setHomeAutoScrollEnabled: (value) => {
              set((state) => {
                state.pages.homeAutoScrollEnabled = value
              })
            },
            homeLoopEnabled: true,
            setHomeLoopEnabled: (value) => {
              set((state) => {
                state.pages.homeLoopEnabled = value
              })
            },
          },
          desktop: {
            data: {
              minimizeToTray: false,
            },
            actions: {
              setMinimizeToTray: (value) => {
                set((state) => {
                  state.desktop.data.minimizeToTray = value
                })
              },
            },
          },
          command: {
            open: false,
            setOpen: (value) => {
              set((state) => {
                state.command.open = value
              })
            },
          },
          update: {
            openDialog: false,
            setOpenDialog: (value) => {
              set((state) => {
                state.update.openDialog = value
              })
            },
            remindOnNextBoot: false,
            setRemindOnNextBoot: (value) => {
              set((state) => {
                state.update.remindOnNextBoot = value
              })
            },
          },
          settings: {
            openDialog: false,
            setOpenDialog: (value) => {
              set((state) => {
                state.settings.openDialog = value
              })
            },
            currentPage: 'appearance',
            setCurrentPage: (page) => {
              set((state) => {
                state.settings.currentPage = page
              })
            },
          },
          actions: {
            setOsType: (value) => {
              set((state) => {
                state.data.osType = value
              })
            },
            setUrl: (value) => {
              set((state) => {
                state.data.url = value
              })
            },
            setUsername: (value) => {
              set((state) => {
                state.data.username = value
              })
            },
            setPassword: (value) => {
              set((state) => {
                state.data.password = value
              })
            },
            saveConfig: async ({ url, username, password }: IServerConfig) => {
              const result = await checkSignIn(url, username, password)
              set((state) => {
                state.data.isServerConfigured = result.ok
                if (!result.ok) return
                state.data.url = url
                state.data.username = username
                state.data.password = result.token
                state.data.authType = TOKEN_SIGN_IN
                state.data.protocolVersion = result.info.protocolVersion
                state.data.serverType = result.info.type
                state.data.extensionsSupported = result.info.extensionsSupported
              })
              return result
            },
            removeConfig: () => {
              set((state) => {
                state.data.isServerConfigured = false
                state.data.osType = ''
                state.data.url = ''
                state.data.username = ''
                state.data.password = ''
                state.data.authType = TOKEN_SIGN_IN
                state.data.protocolVersion = '1.16.0'
                state.data.serverType = 'navidrome'
                state.data.extensionsSupported = {}
                state.pages.showInfoPanel = true
                state.pages.hideArtistsSection = false
                state.pages.hideSongsSection = false
                state.pages.hideAlbumsSection = false
                state.pages.hideFavoritesSection = false
                state.pages.hidePlaylistsSection = false
                state.pages.artistsPageViewType = 'table'
                state.pages.homeAutoScrollEnabled = true
                state.pages.homeLoopEnabled = true
              })
            },
            setLogoutDialogState: (value) => {
              set((state) => {
                state.data.logoutDialogState = value
              })
            },
          },
        })),
        {
          name: 'app_store',
        },
      ),
      {
        name: 'app_store',
        storage: signInStorage(),
        version: 1,
        merge: (persistedState, currentState) => {
          try {
            const saved = (persistedState ?? {}) as Partial<IAppContext>
            // What 0.8.0 no longer has (podcasts, internet radio, accounts,
            // settings of the web version) stays out of the store.
            const merged = merge(
              currentState,
              omit(pick(saved, ['data', 'artwork', 'pages', 'desktop']), [
                'pages.hideRadiosSection',
                'data.songCount',
              ]),
            )
            const token = tokenFromEncodedPassword(merged.data.password)
            if (token) merged.data.password = token
            merged.data.authType = TOKEN_SIGN_IN
            return merged
          } catch (error) {
            logger.error('[AppStore] [merge] - Unable to merge states', error)

            return currentState
          }
        },
        partialize: (state) => {
          const appStore = omit(
            state,
            'data.logoutDialogState',
            'command.open',
            'update',
            'settings',
          )

          return appStore
        },
      },
    ),
  ),
  shallow,
)

useAppStore.subscribe(
  (state) => state.desktop.data,
  (data) => {
    if (!isDesktop()) return

    window.api.saveAppSettings(data)
  },
  {
    equalityFn: shallow,
  },
)

export const useAppData = () => useAppStore((state) => state.data)
export const useAppAnimatedCovers = () => useAppStore((state) => state.artwork)
export const useAppPages = () => useAppStore((state) => state.pages)
export const useAppDesktopData = () =>
  useAppStore((state) => state.desktop.data)
export const useAppDesktopActions = () =>
  useAppStore((state) => state.desktop.actions)
export const useAppActions = () => useAppStore((state) => state.actions)
export const useAppUpdate = () => useAppStore((state) => state.update)
export const useAppSettings = () => useAppStore((state) => state.settings)

/** The user menu's and the app menu's About: Settings, at the About page. */
export function openSettingsAbout() {
  const { settings } = useAppStore.getState()
  settings.setCurrentPage('about')
  settings.setOpenDialog(true)
}
export const useAppArtistsViewType = () =>
  useAppStore((state) => {
    const { artistsPageViewType, setArtistsPageViewType } = state.pages

    const isTableView = artistsPageViewType === 'table'
    const isGridView = artistsPageViewType === 'grid'

    return {
      artistsPageViewType,
      setArtistsPageViewType,
      isTableView,
      isGridView,
    }
  })
export const useAppCaches = () =>
  useAppStore((state) => ({
    lyricsCacheEnabled: state.pages.lyricsCacheEnabled,
    setLyricsCacheEnabled: state.pages.setLyricsCacheEnabled,
    mediaCacheEnabled: state.pages.mediaCacheEnabled,
    setMediaCacheEnabled: state.pages.setMediaCacheEnabled,
  }))

export const useAppMediaCache = () =>
  useAppStore((state) => state.pages.mediaCacheEnabled)
