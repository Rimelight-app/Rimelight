import merge from 'lodash/merge'
import { devtools, persist, subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { createWithEqualityFn } from 'zustand/traditional'
import { IThemeContext, isTheme, Theme } from '@/types/themeContext'
import { getValidThemeFromEnv } from '@/utils/theme'

const appThemeFromEnv = getValidThemeFromEnv()

export const useThemeStore = createWithEqualityFn<IThemeContext>()(
  subscribeWithSelector(
    persist(
      devtools(
        immer((set) => ({
          theme: appThemeFromEnv || Theme.Glass,
          setTheme: (theme: Theme) => {
            set((state) => {
              state.theme = theme
            })
          },
        })),
        {
          name: 'theme_store',
        },
      ),
      {
        name: 'theme_store',
        version: 2,
        migrate: (persisted) => ({
          ...(persisted as object),
          theme: Theme.Glass,
        }),
        merge: (persistedState, currentState) => {
          if (appThemeFromEnv) {
            if (persistedState && typeof persistedState === 'object') {
              persistedState = {
                ...persistedState,
                theme: appThemeFromEnv,
              }
            }
          }

          const merged = merge(currentState, persistedState)
          // A theme this version doesn't have (0.7.0 removed the 23 themes
          // inherited from Aonsoku): back to Glass.
          if (!isTheme(merged.theme)) merged.theme = Theme.Glass
          return merged
        },
      },
    ),
  ),
)

export const useTheme = () => useThemeStore((state) => state)
