import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { MINI_DEFAULTS } from '../../electron/main/core/mini/rules'
import type { MiniSettings } from '../../electron/preload/mini-types'

export type StreamFormat = 'opus' | 'mp3' | 'aac'
export type LyricsSize = 's' | 'm' | 'l'
export type BackdropMode = 'off' | 'dim' | 'normal' | 'vivid'
export type StartPage = '/' | '/library/albums' | '/search' | '/stats'

interface RimelightSettings {
  /** '0' = original quality, otherwise a kbps cap the server transcodes to. */
  maxBitRate: string
  streamFormat: StreamFormat
  showQuality: boolean
  lyricsSize: LyricsSize
  backdrop: BackdropMode
  startPage: StartPage
  /**
   * "Continue on other devices": save the queue to the server so Rimelight on
   * the phone (or another app, e.g. Symfonium) can continue it.
   */
  syncQueue: boolean
  /**
   * Per server and user (`user@url`): the latest server `changed` of a saved
   * queue this device has dealt with (continued, dismissed or played over).
   * Always a value copied from the server, never this device's clock.
   */
  handledChanged: Record<string, string>
  /** Add similar songs when the queue is about to run out. */
  autoDj: boolean
  /** Spectrum visualizer on the Now Playing page. */
  visualizer: boolean
  /** Song progress on the taskbar button (Windows). */
  taskbarProgress: boolean
  /** Songs follow each other without a pause (the next one is prepared). */
  gapless: boolean
  /** Keep the computer from sleeping while music plays (the screen may sleep). */
  keepAwake: boolean
  /** Settings → Desktop → Mini player (0.8.1). */
  miniPlayer: Partial<MiniSettings>
  set: (patch: Partial<Omit<RimelightSettings, 'set'>>) => void
}

export const useRimelightSettings = create<RimelightSettings>()(
  persist(
    (set) => ({
      maxBitRate: '0',
      streamFormat: 'opus',
      showQuality: true,
      lyricsSize: 'm',
      backdrop: 'normal',
      startPage: '/',
      syncQueue: false,
      handledChanged: {},
      autoDj: false,
      visualizer: false,
      taskbarProgress: true,
      gapless: true,
      keepAwake: true,
      miniPlayer: {},
      set: (patch) => set(patch),
    }),
    { name: 'clearplay_settings' },
  ),
)

/** What isn't saved yet is as it starts: on. */
const withDefaults = (saved: Partial<MiniSettings>): MiniSettings => ({
  ...MINI_DEFAULTS,
  ...saved,
})

export const miniSettings = () =>
  withDefaults(useRimelightSettings.getState().miniPlayer)

export const useMiniSettings = () =>
  withDefaults(useRimelightSettings((s) => s.miniPlayer))

export const setMiniSettings = (patch: Partial<MiniSettings>) => {
  const { miniPlayer, set } = useRimelightSettings.getState()
  set({ miniPlayer: { ...miniPlayer, ...patch } })
}
