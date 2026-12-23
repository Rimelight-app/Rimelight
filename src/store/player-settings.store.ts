import { subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'
import type { IPlayerSettings } from '@/types/playerContext'

/**
 * The player's settings. Saved with the rest of the player under
 * "player_store" (playback/save.ts), as before 0.8.0.
 */
export const blurSettings = {
  min: 20,
  max: 100,
  step: 10,
}

export const usePlayerSettingsStore = createWithEqualityFn<IPlayerSettings>()(
  subscribeWithSelector(
    immer((set) => ({
      privacy: {
        lrclib: {
          // Rimelight: lyrics come from your server; online lookup is opt-in.
          enabled: false,
          setEnabled(value) {
            set((state) => {
              state.privacy.lrclib.enabled = value
            })
          },
          customUrlEnabled: false,
          setCustomUrlEnabled(value) {
            set((state) => {
              state.privacy.lrclib.customUrlEnabled = value
            })
          },
          customUrl: 'https://lrclib.net',
          setCustomUrl(value) {
            set((state) => {
              state.privacy.lrclib.customUrl = value
            })
          },
        },
      },
      volume: {
        min: 0,
        max: 100,
        step: 1,
        wheelStep: 5,
      },
      fullscreen: {
        autoFullscreenEnabled: false,
        setAutoFullscreenEnabled: (value) => {
          set((state) => {
            state.fullscreen.autoFullscreenEnabled = value
          })
        },
      },
      lyrics: {
        preferSyncedLyrics: true,
        setPreferSyncedLyrics: (value) => {
          set((state) => {
            state.lyrics.preferSyncedLyrics = value
          })
        },
      },
      replayGain: {
        values: {
          enabled: false,
          type: 'track',
          preAmp: 0,
          error: false,
          defaultGain: -6,
        },
        actions: {
          setReplayGainEnabled: (value) => {
            set((state) => {
              state.replayGain.values.enabled = value
            })
          },
          setReplayGainType: (value) => {
            set((state) => {
              state.replayGain.values.type = value
            })
          },
          setReplayGainPreAmp: (value) => {
            set((state) => {
              state.replayGain.values.preAmp = value
            })
          },
          setReplayGainError: (value) => {
            set((state) => {
              state.replayGain.values.error = value
            })
          },
          setReplayGainDefaultGain: (value) => {
            set((state) => {
              state.replayGain.values.defaultGain = value
            })
          },
        },
      },
      colors: {
        currentSongColor: null,
        currentSongColorIntensity: 0.65,
        bigPlayer: {
          useSongColor: false,
          blur: {
            value: 40,
            settings: blurSettings,
          },
        },
        queue: {
          useSongColor: false,
        },
      },
    })),
  ),
  shallow,
)

/** Signing out: these go back to their first values. */
export const resetPlayerSettings = () =>
  usePlayerSettingsStore.setState((state) => {
    state.colors.queue.useSongColor = false
    state.colors.bigPlayer.useSongColor = false
    state.colors.bigPlayer.blur.value = 40
    state.colors.bigPlayer.blur.settings = blurSettings
    state.colors.currentSongColorIntensity = 0.65
    state.fullscreen.autoFullscreenEnabled = false
    state.lyrics.preferSyncedLyrics = false
    state.replayGain.values = {
      enabled: false,
      type: 'track',
      preAmp: 0,
      error: false,
      defaultGain: -6,
    }
  })

export const setSongColors = (
  change: (colors: IPlayerSettings['colors']) => void,
) => usePlayerSettingsStore.setState((state) => change(state.colors))
