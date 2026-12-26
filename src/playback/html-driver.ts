import { serverAnswers } from '@/service/connection'
import { handleSongError } from '@/service/playback-errors'
import { useAppStore } from '@/store/app.store'
import { useAudioFx } from '@/store/audio-fx.store'
import { usePlayerSettingsStore } from '@/store/player-settings.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import type { ISong } from '@/types/responses/song'
import {
  serverAllowsCors,
  setAudioGraphFallback,
} from '@/utils/audio-graph-fallback'
import { logger } from '@/utils/logger'
import { calculateReplayGain, replayGainFor } from '@/utils/replayGain'
import { builtinSongUrl } from '@/utils/song-stream-url'
import { setPlayingState } from './commands'
import type { Driver } from './engine'
import { HtmlSongElement } from './html-song-player'
import { SongGraph } from './song-graph'
import { usePlaybackStore } from './stores'

const TEST_ID = 'player-song-audio'

const gainSettings = () => usePlayerSettingsStore.getState().replayGain.values

/** ReplayGain factor for a song with the current settings (1 = off). */
function replayGainFactor(song: ISong) {
  const v = gainSettings()
  if (!v.enabled) return 1
  return calculateReplayGain(
    replayGainFor(song, v.type, v.preAmp, v.defaultGain),
  )
}

/** play() is interrupted when the song changes quickly; not an error. */
const interrupted = (error: unknown) =>
  (error as DOMException)?.name === 'AbortError'

/**
 * The built-in engine: HtmlSongElement's two <audio> elements (near-gapless:
 * the next song is loaded ahead and starts the moment the current one ends)
 * and their audio graph (volume, equaliser, ReplayGain, visualiser).
 */
export class HtmlDriver implements Driver {
  private readonly song: HtmlSongElement
  private readonly graph: SongGraph
  private readonly host = document.createElement('span')

  constructor() {
    // Cross-origin audio for the graph, unless the server refuses it.
    const graph = !gainSettings().error
    this.song = new HtmlSongElement({
      enabled: () => useRimelightSettings.getState().gapless,
      urlFor: (s) => {
        const { maxBitRate, streamFormat } = useRimelightSettings.getState()
        return builtinSongUrl(s, {
          mediaCache: useAppStore.getState().pages.mediaCacheEnabled,
          maxBitRate,
          streamFormat,
        })
      },
      prepare: (el, s) => this.graph.setReplayGain(el, replayGainFactor(s)),
      speed: () => useAudioFx.getState().speed,
    })
    this.song.crossOrigin = graph ? 'anonymous' : null
    this.graph = new SongGraph(this.song.elements, graph)

    // Both elements in the page (hidden); the playing one carries the test
    // id (queue-sync reads it, like the single element before).
    this.host.hidden = true
    this.host.dataset.htmlSongPlayer = ''
    this.host.append(...this.song.elements)
    document.body.append(this.host)
    this.mark()
    this.song.addEventListener('loadedmetadata', () => this.mark())
    this.song.addEventListener('error', () => this.failed())
    // The elements' own volume; the slider moves the graph.
    this.song.addEventListener('loadstart', () => {
      this.song.volume = usePlaybackStore.getState().volume / 100
    })
  }

  get element() {
    // The same contract (html-song-player.ts), so the rest need not know.
    return this.song as unknown as HTMLAudioElement
  }

  private mark() {
    for (const el of this.song.elements) {
      const id = el === this.song.element ? TEST_ID : `${TEST_ID}-next`
      if (el.dataset.testid !== id) el.dataset.testid = id
    }
  }

  setLoop(loop: boolean) {
    this.song.loop = loop
  }

  setSong(song: ISong, url: string, playing: boolean) {
    this.song.setSong(song, url)
    if (playing) this.start()
    else if (!this.song.paused) this.song.pause()
  }

  noteSong(song: ISong) {
    this.song.song = song
  }

  setPlaying(playing: boolean) {
    if (!playing) {
      this.song.pause()
      return
    }
    // Its source failed (the server was away) and it was paused: an element
    // never plays a failed source, it has to be asked for again. Until 0.7.5
    // Play said "playing" and nothing was heard. It goes on where it was.
    if (this.song.error) this.song.reload()
    this.start()
  }

  private async start() {
    try {
      await this.graph.resume()
      if (usePlaybackStore.getState().isPlaying) await this.song.play()
    } catch (error) {
      if (interrupted(error)) return
      // The source failed: the element's error event handles it.
      if (this.song.error) return
      logger.error('Audio playback failed', error)
      this.failed()
    }
  }

  setVolume(volume: number) {
    this.song.volume = volume
    this.graph.setVolume(volume)
  }

  setSpeed(speed: number) {
    // The pitch is kept by the browser.
    this.song.defaultPlaybackRate = speed
    this.song.playbackRate = speed
  }

  applyGain() {
    if (this.song.song)
      this.graph.setReplayGain(
        this.song.element,
        replayGainFactor(this.song.song),
      )
  }

  checkNext() {
    this.song.maybePreload()
  }

  private async failed() {
    const audio = this.song.element
    logger.error('Audio load error', {
      src: audio.src,
      networkState: audio.networkState,
      readyState: audio.readyState,
      error: audio.error,
    })
    // Only drop the audio graph (EQ, visualizer) when the server answers but
    // refuses cross-origin audio; a bad file or a server that is down must
    // not turn them off. The fallback lasts this session.
    if (
      !gainSettings().error &&
      (await serverAnswers()) &&
      !(await serverAllowsCors(audio.src))
    ) {
      setAudioGraphFallback(true)
      usePlayerSettingsStore
        .getState()
        .replayGain.actions.setReplayGainError(true)
      window.location.reload()
      return
    }
    const failed = this.song.song
    if (!failed) return
    handleSongError(failed.id, () => {
      // load() pauses a playing element (and the store with it).
      const wasPlaying = usePlaybackStore.getState().isPlaying
      this.song.reload()
      if (wasPlaying) {
        setPlayingState(true)
        this.song.play().catch(() => undefined)
      }
    })
  }

  close() {
    this.song.detach()
    this.graph.close()
    this.host.remove()
  }
}
