import { flightLog } from '@/app/components/fullscreen/cover-flight'
import { lensMapStats } from '@/app/components/liquid/lens'
import { queryClient } from '@/lib/queryClient'
import * as library from '@/library'
import { audioEngine } from '@/playback/audio-output'
import { currentHtmlElement } from '@/playback/html-song-player'
import { currentMpvElement } from '@/playback/mpv-player'
import { useConnectionStore } from '@/service/connection'
import { subsonic } from '@/service/subsonic'
import { useAppStore } from '@/store/app.store'
import { useAudioFx, useSleepTimer } from '@/store/audio-fx.store'
import { useBitPerfect, useMpvRuntime } from '@/store/bitperfect.store'
import { useEffectsStore } from '@/store/effects.store'
import { useHandoffStore } from '@/store/handoff.store'
import { usePlayerStore } from '@/store/player.store'
import { useRatingsStore } from '@/store/ratings.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { useScrobbleStore } from '@/store/scrobble.store'
import { useServersStore } from '@/store/servers.store'
import { useThemeStore } from '@/store/theme.store'
import probeUrl from './level-probe-worklet.js?url&no-inline'
import { resolveOutputDevice } from './output-device'

type Level = { t: number; peak: number; rms: number }
type Mark = { t: number; label: string }

/**
 * Built-in engine: the level of what plays, per millisecond, taken from the
 * last node of the audio graph (audioEngine.tap, the one the visualizer
 * reads), with the context time of every song change. For the gapless
 * tests (tools/dev-rig/gapless-measure.mjs, e2e-gapless.mjs).
 */
function createLevelProbe() {
  let levels: Level[] = []
  let marks: Mark[] = []
  let node: AudioWorkletNode | null = null
  let tap: AudioNode | null = null
  let ctx: AudioContext | null = null
  let unsub: (() => void) | null = null
  let lastSong: string | null = null

  const attach = async () => {
    const now = audioEngine.ctx
    if (!now || !audioEngine.tap) return false
    if (node && tap === audioEngine.tap && ctx === now) return true
    node?.disconnect()
    if (ctx !== now) await now.audioWorklet.addModule(probeUrl)
    ctx = now
    tap = audioEngine.tap
    node = new AudioWorkletNode(now, 'rimelight-level-probe')
    node.port.onmessage = (e: MessageEvent<number[]>) => {
      const b = e.data
      for (let i = 0; i < b.length; i += 3)
        levels.push({ t: b[i], peak: b[i + 1], rms: b[i + 2] })
      if (levels.length > 900_000) levels = levels.slice(-600_000)
    }
    // Nodes are only run when something downstream pulls them.
    const mute = now.createGain()
    mute.gain.value = 0
    tap.connect(node)
    node.connect(mute)
    mute.connect(now.destination)
    return true
  }

  return {
    /** Starts listening; true once attached to the graph. */
    async start() {
      if (!unsub) {
        lastSong = usePlayerStore.getState().songlist.currentSong?.id ?? null
        unsub = usePlayerStore.subscribe((s) => {
          const id = s.songlist.currentSong?.id ?? null
          if (id !== lastSong) {
            lastSong = id
            marks.push({
              t: audioEngine.ctx?.currentTime ?? -1,
              label: id ?? '',
            })
          }
        })
      }
      return attach()
    },
    /** Re-attaches if the graph was rebuilt; true when attached. */
    check: () => attach(),
    now: () => audioEngine.ctx?.currentTime ?? null,
    read: (from = 0) => ({
      levels: levels.filter((l) => l.t >= from),
      marks: marks.filter((m) => m.t >= from),
      rate: audioEngine.ctx?.sampleRate ?? null,
    }),
    mark: (label: string) =>
      marks.push({ t: audioEngine.ctx?.currentTime ?? -1, label }),
    clear() {
      levels = []
      marks = []
    },
    stop() {
      unsub?.()
      unsub = null
      node?.disconnect()
      node = null
    },
  }
}

/**
 * Exposes the player store to the automated UI tests (tools/dev-rig/e2e.mjs),
 * only when the app was started by them (RIMELIGHT_E2E=1 adds ?e2e=1).
 * Tests read state through it; they still click the real buttons.
 */
export function installTestHook() {
  if (new URLSearchParams(window.location.search).get('e2e') !== '1') return
  Object.assign(window, {
    __cp: {
      app: useAppStore,
      player: usePlayerStore,
      ratings: useRatingsStore,
      audioFx: useAudioFx,
      resolveOutputDevice,
      bitPerfect: useBitPerfect,
      sleep: useSleepTimer,
      mpv: useMpvRuntime,
      mpvElement: currentMpvElement,
      htmlElement: currentHtmlElement,
      settings: useRimelightSettings,
      servers: useServersStore,
      handoff: useHandoffStore,
      connection: useConnectionStore,
      theme: useThemeStore,
      effects: useEffectsStore,
      levelProbe: createLevelProbe(),
      lensMapStats,
      coverFlight: flightLog,
      queryClient,
      scrobble: useScrobbleStore,
      library: {
        store: library.useLibraryStore,
        checkNow: library.checkNow,
        lookAt: library.lookAt,
        readAgain: library.readAgain,
      },
      star: (id: string, on: boolean) =>
        subsonic.star.handleStarItem({ id, starred: !on }),
      playlists: subsonic.playlists,
    },
  })
}
