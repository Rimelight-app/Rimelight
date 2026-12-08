/**
 * Settings backup (0.6.7): reads the stores into a plain snapshot and writes
 * a restored one back through the stores' own setters, so their persistence,
 * migrations and observers run as for a change made by hand. The rules (what
 * the file holds, what is valid) are in settings-backup.ts.
 */
import { getAppInfo } from '@/utils/appName'
import { isLinux, isMacOS } from '@/utils/desktop'
import { useAppStore } from '@/store/app.store'
import { useAudioFx } from '@/store/audio-fx.store'
import { useBitPerfect } from '@/store/bitperfect.store'
import { useEffectsStore } from '@/store/effects.store'
import { useLangStore } from '@/store/lang.store'
import { usePlayerStore } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { useScrobbleStore } from '@/store/scrobble.store'
import { useServersStore } from '@/store/servers.store'
import { useThemeStore } from '@/store/theme.store'
import type { Theme } from '@/types/themeContext'
import {
  type AppInfo,
  type Capabilities,
  DESKTOP_KEYS,
  type Json,
  type Server,
  type Snapshot,
  THEMES,
} from './settings-backup'

// The file's theme list is the app's (checked when compiling).
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
export const themesMatch: Same<`${Theme}`, (typeof THEMES)[number]> = true

type Access = { get: () => Json | undefined; set: (v: never) => void }

const app = () => useAppStore.getState()
const player = () => usePlayerStore.getState()
const rl = () => useRimelightSettings.getState()
const fx = () => useAudioFx.getState()

/** Each desktop key: where it lives and the setter that changes it by hand. */
const DESKTOP: Record<string, Access> = {
  'desktop.servers.autoSelectFastest': {
    get: () => useServersStore.getState().autoSelectFastest,
    set: (v: boolean) => useServersStore.getState().setAutoSelectFastest(v),
  },
  'desktop.interface.startPage': {
    get: () => rl().startPage,
    set: (v: ReturnType<typeof rl>['startPage']) => rl().set({ startPage: v }),
  },
  'desktop.interface.lyricsSize': {
    get: () => rl().lyricsSize,
    set: (v: ReturnType<typeof rl>['lyricsSize']) =>
      rl().set({ lyricsSize: v }),
  },
  'desktop.interface.showQuality': {
    get: () => rl().showQuality,
    set: (v: boolean) => rl().set({ showQuality: v }),
  },
  'desktop.interface.visualizer': {
    get: () => rl().visualizer,
    set: (v: boolean) => rl().set({ visualizer: v }),
  },
  'desktop.appearance.autoFullscreen': {
    get: () => player().settings.fullscreen.autoFullscreenEnabled,
    set: (v: boolean) =>
      player().settings.fullscreen.setAutoFullscreenEnabled(v),
  },
  'desktop.appearance.reduceEffects': {
    get: () => useEffectsStore.getState().reduceEffects,
    set: (v: boolean) => useEffectsStore.getState().setReduceEffects(v),
  },
  'desktop.appearance.theme': {
    get: () => useThemeStore.getState().theme,
    set: (v: Theme) => useThemeStore.getState().setTheme(v),
  },
  'desktop.colors.fullPlayer': {
    get: () => player().settings.colors.bigPlayer.useSongColor,
    set: (v: boolean) => player().actions.setUseSongColorOnBigPlayer(v),
  },
  'desktop.colors.intensity': {
    get: () => player().settings.colors.currentSongColorIntensity,
    set: (v: number) => player().actions.setCurrentSongIntensity(v),
  },
  'desktop.colors.fullPlayerBlur': {
    get: () => player().settings.colors.bigPlayer.blur.value,
    set: (v: number) => player().actions.setBigPlayerBlurValue(v),
  },
  'desktop.language': {
    get: () => useLangStore.getState().langCode || undefined,
    set: (v: string) => useLangStore.getState().setLang(v),
  },
  'desktop.output.infoPlacement': {
    get: () => useBitPerfect.getState().placement,
    set: (v: 'settings' | 'player') =>
      useBitPerfect.getState().set({ placement: v }),
  },
  'desktop.equalizer.enabled': {
    get: () => fx().eqEnabled,
    set: (v: boolean) => fx().set({ eqEnabled: v }),
  },
  'desktop.equalizer.preset': {
    get: () => fx().eqPreset,
    set: (v: string) => fx().set({ eqPreset: v }),
  },
  'desktop.equalizer.preamp': {
    get: () => fx().preamp,
    set: (v: number) => fx().set({ preamp: v }),
  },
  'desktop.equalizer.gains': {
    get: () => [...fx().eqGains],
    set: (v: number[]) => fx().set({ eqGains: [...v] }),
  },
  'desktop.sound.mono': {
    get: () => fx().mono,
    set: (v: boolean) => fx().set({ mono: v }),
  },
  'desktop.sound.speed': {
    get: () => fx().speed,
    set: (v: number) => fx().set({ speed: v }),
  },
  'desktop.playback.gapless': {
    get: () => rl().gapless,
    set: (v: boolean) => rl().set({ gapless: v }),
  },
  'desktop.replayGain.enabled': {
    get: () => player().settings.replayGain.values.enabled,
    set: (v: boolean) =>
      player().settings.replayGain.actions.setReplayGainEnabled(v),
  },
  'desktop.replayGain.mode': {
    get: () => player().settings.replayGain.values.type,
    set: (v: 'track' | 'album') =>
      player().settings.replayGain.actions.setReplayGainType(
        v as Parameters<
          ReturnType<
            typeof player
          >['settings']['replayGain']['actions']['setReplayGainType']
        >[0],
      ),
  },
  'desktop.replayGain.preAmp': {
    get: () => player().settings.replayGain.values.preAmp,
    set: (v: number) =>
      player().settings.replayGain.actions.setReplayGainPreAmp(v),
  },
  'desktop.replayGain.defaultGain': {
    get: () => player().settings.replayGain.values.defaultGain,
    set: (v: number) =>
      player().settings.replayGain.actions.setReplayGainDefaultGain(v),
  },
  'desktop.lyrics.preferSynced': {
    get: () => player().settings.lyrics.preferSyncedLyrics,
    set: (v: boolean) => player().settings.lyrics.setPreferSyncedLyrics(v),
  },
  'desktop.home.autoScroll': {
    get: () => app().pages.homeAutoScrollEnabled,
    set: (v: boolean) => app().pages.setHomeAutoScrollEnabled(v),
  },
  'desktop.home.loop': {
    get: () => app().pages.homeLoopEnabled,
    set: (v: boolean) => app().pages.setHomeLoopEnabled(v),
  },
  // The Settings page shows these as "shown" switches over "hide…" values.
  'desktop.sidebar.artists': {
    get: () => !app().pages.hideArtistsSection,
    set: (v: boolean) => app().pages.setHideArtistsSection(!v),
  },
  'desktop.sidebar.songs': {
    get: () => !app().pages.hideSongsSection,
    set: (v: boolean) => app().pages.setHideSongsSection(!v),
  },
  'desktop.sidebar.albums': {
    get: () => !app().pages.hideAlbumsSection,
    set: (v: boolean) => app().pages.setHideAlbumsSection(!v),
  },
  'desktop.sidebar.genres': {
    get: () => !app().pages.hideGenresSection,
    set: (v: boolean) => app().pages.setHideGenresSection(!v),
  },
  'desktop.sidebar.radios': {
    get: () => !app().pages.hideRadiosSection,
    set: (v: boolean) => app().pages.setHideRadiosSection(!v),
  },
  'desktop.sidebar.favorites': {
    get: () => !app().pages.hideFavoritesSection,
    set: (v: boolean) => app().pages.setHideFavoritesSection(!v),
  },
  'desktop.sidebar.playlists': {
    get: () => !app().pages.hidePlaylistsSection,
    set: (v: boolean) => app().pages.setHidePlaylistsSection(!v),
  },
  'desktop.podcasts.active': {
    get: () => app().podcasts.active,
    set: (v: boolean) => app().podcasts.setActive(v),
  },
  'desktop.podcasts.serviceUrl': {
    get: () => app().podcasts.serviceUrl || undefined,
    set: (v: string) => app().podcasts.setServiceUrl(v),
  },
  'desktop.podcasts.useDefaultUser': {
    get: () => app().podcasts.useDefaultUser,
    set: (v: boolean) => app().podcasts.setUseDefaultUser(v),
  },
  'desktop.storage.keepLyrics': {
    get: () => app().pages.lyricsCacheEnabled,
    set: (v: boolean) => app().pages.setLyricsCacheEnabled(v),
  },
  'desktop.storage.keepSongs': {
    get: () => app().pages.mediaCacheEnabled,
    set: (v: boolean) => app().pages.setMediaCacheEnabled(v),
  },
  'desktop.system.minimizeToTray': {
    get: () => app().desktop.data.minimizeToTray,
    set: (v: boolean) => app().desktop.actions.setMinimizeToTray(v),
  },
  'desktop.system.taskbarProgress': {
    get: () => rl().taskbarProgress,
    set: (v: boolean) => rl().set({ taskbarProgress: v }),
  },
  'desktop.system.keepAwake': {
    get: () => rl().keepAwake,
    set: (v: boolean) => rl().set({ keepAwake: v }),
  },
  'desktop.liveCovers.customUrlEnabled': {
    get: () => app().artwork.customUrlEnabled,
    set: (v: boolean) => app().artwork.setCustomUrlEnabled(v),
  },
  'desktop.liveCovers.baseUrl': {
    get: () => app().artwork.baseUrl || undefined,
    set: (v: string) => app().artwork.setBaseUrl(v),
  },
  'desktop.lrclib.enabled': {
    get: () => player().settings.privacy.lrclib.enabled,
    set: (v: boolean) => player().settings.privacy.lrclib.setEnabled(v),
  },
  'desktop.lrclib.customUrlEnabled': {
    get: () => player().settings.privacy.lrclib.customUrlEnabled,
    set: (v: boolean) =>
      player().settings.privacy.lrclib.setCustomUrlEnabled(v),
  },
  'desktop.lrclib.customUrl': {
    get: () => player().settings.privacy.lrclib.customUrl || undefined,
    set: (v: string) => player().settings.privacy.lrclib.setCustomUrl(v),
  },
}

// Every key of the file has a place here (and nothing else is written).
for (const { key } of DESKTOP_KEYS) {
  if (!DESKTOP[key]) throw new Error(`settings backup: no store for ${key}`)
}

/** The settings as they are now. */
export function readSnapshot(): Snapshot {
  const s = rl()
  const art = app().artwork
  const desktop: Record<string, Json> = {}
  for (const { key } of DESKTOP_KEYS) {
    const v = DESKTOP[key].get()
    if (v !== undefined) desktop[key] = structuredClone(v)
  }
  return {
    maxBitRate: s.maxBitRate,
    streamFormat: s.streamFormat,
    backdrop: s.backdrop,
    autoDj: s.autoDj,
    syncQueue: s.syncQueue,
    scrobble: useScrobbleStore.getState().enabled,
    artwork: {
      enabled: art.enabled,
      album: art.screens.album,
      playerBar: art.screens.playerBar,
      fullscreen: art.screens.fullscreen,
    },
    desktop,
  }
}

/** One write per setting, as the Settings pages make it. */
function writes(next: Snapshot, now: Snapshot): (() => void)[] {
  const out: (() => void)[] = []
  const s = rl()
  if (next.maxBitRate !== now.maxBitRate)
    out.push(() => s.set({ maxBitRate: next.maxBitRate }))
  if (next.streamFormat !== now.streamFormat)
    out.push(() =>
      s.set({ streamFormat: next.streamFormat as typeof s.streamFormat }),
    )
  if (next.backdrop !== now.backdrop)
    out.push(() => s.set({ backdrop: next.backdrop as typeof s.backdrop }))
  if (next.autoDj !== now.autoDj) out.push(() => s.set({ autoDj: next.autoDj }))
  if (next.syncQueue !== now.syncQueue)
    out.push(() => s.set({ syncQueue: next.syncQueue }))
  if (next.scrobble !== now.scrobble)
    out.push(() => useScrobbleStore.getState().setEnabled(next.scrobble))
  const a = app().artwork
  if (next.artwork.album !== now.artwork.album)
    out.push(() => a.screens.setAlbum(next.artwork.album))
  if (next.artwork.playerBar !== now.artwork.playerBar)
    out.push(() => a.screens.setPlayerBar(next.artwork.playerBar))
  if (next.artwork.fullscreen !== now.artwork.fullscreen)
    out.push(() => a.screens.setFullscreen(next.artwork.fullscreen))
  if (next.artwork.enabled !== now.artwork.enabled)
    out.push(() => a.setEnabled(next.artwork.enabled))
  for (const { key } of DESKTOP_KEYS) {
    const v = next.desktop[key]
    if (v === undefined) continue
    if (JSON.stringify(v) === JSON.stringify(now.desktop[key])) continue
    out.push(() => (DESKTOP[key].set as (x: Json) => void)(v))
  }
  return out
}

/**
 * Writes `next` in one go. If a write throws, what was already written is
 * put back and the error is thrown again (nothing stays half restored).
 */
export function applySnapshot(next: Snapshot) {
  const before = readSnapshot()
  const steps = writes(next, before)
  let done = 0
  try {
    for (const step of steps) {
      step()
      done++
    }
  } catch (e) {
    if (done > 0) {
      for (const undo of writes(before, readSnapshot())) {
        try {
          undo()
        } catch {
          /* keep putting back the rest */
        }
      }
    }
    throw e
  }
}

/** The signed-in server's address and user name (never its password). */
export function activeServer(): Server | null {
  const d = app().data
  if (!d.isServerConfigured || !d.url) return null
  return { url: d.url, username: d.username }
}

/** A server is saved (then the file's server is never used). */
export function hasSavedServer(): boolean {
  return (
    useServersStore.getState().servers.length > 0 ||
    app().data.isServerConfigured
  )
}

export function appInfo(): AppInfo {
  return {
    version: getAppInfo().version,
    platform: isMacOS ? 'macos' : isLinux ? 'linux' : 'windows',
  }
}

export function capabilities(): Capabilities {
  return { lrclibAvailable: !window.DISABLE_LRCLIB }
}
