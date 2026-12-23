import {
  MutableRefObject,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react'
import { useSongGraph } from '@/app/hooks/use-song-graph'
import { serverAnswers } from '@/service/connection'
import { HtmlSongElement } from '@/service/html-song-player'
import { followMedia } from '@/service/playback-clock'
import { handleSongError as handlePlaybackError } from '@/service/playback-errors'
import { useAppStore } from '@/store/app.store'
import { useAudioFx, useSleepTimer } from '@/store/audio-fx.store'
import {
  usePlayerIsPlaying,
  usePlayerStore,
  usePlayerVolume,
  useReplayGainActions,
  useReplayGainState,
} from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import type { ISong } from '@/types/responses/song'
import {
  serverAllowsCors,
  setAudioGraphFallback,
} from '@/utils/audio-graph-fallback'
import { logger } from '@/utils/logger'
import { calculateReplayGain, replayGainFor } from '@/utils/replayGain'
import { builtinSongUrl } from '@/utils/song-stream-url'

type Handler = () => void

type HtmlSongAudioProps = {
  audioRef: RefObject<HTMLAudioElement | null>
  song: ISong
  src: string
  loop?: boolean
  onPlay?: Handler
  onPause?: Handler
  onLoadedMetadata?: Handler
  onTimeUpdate?: Handler
  onEnded?: Handler
  onLoadStart?: Handler
  'data-testid'?: string
}

const TEST_ID = 'player-song-audio'

/** ReplayGain factor for a song with the current settings (1 = off). */
function replayGainFactor(song: ISong) {
  const v = usePlayerStore.getState().settings.replayGain.values
  if (!v.enabled) return 1
  return calculateReplayGain(
    replayGainFor(song, v.type, v.preAmp, v.defaultGain),
  )
}

/**
 * Built-in engine, songs: what AudioPlayer (audio.tsx) does for songs, on
 * HtmlSongElement's two elements (near-gapless: the next song is loaded
 * ahead and starts the moment the current one ends). Radio and podcasts keep
 * AudioPlayer.
 */
export function HtmlSongAudio({
  audioRef,
  song,
  src,
  loop = false,
  onPlay,
  onPause,
  onLoadedMetadata,
  onTimeUpdate,
  onEnded,
  onLoadStart,
  'data-testid': testId = TEST_ID,
}: HtmlSongAudioProps) {
  const { replayGainEnabled, replayGainError, replayGainType } =
    useReplayGainState()
  const { replayGainPreAmp, replayGainDefaultGain } = useReplayGainState()
  const { setReplayGainError } = useReplayGainActions()
  const { volume } = usePlayerVolume()
  const isPlaying = usePlayerIsPlaying()
  const speed = useAudioFx((s) => s.speed)
  const hostRef = useRef<HTMLSpanElement>(null)

  // The graph is made after the element; prepare() reaches it through this.
  const graphRef = useRef<ReturnType<typeof useSongGraph> | null>(null)
  const element = useMemo(
    () =>
      new HtmlSongElement({
        enabled: () => useRimelightSettings.getState().gapless,
        urlFor: (s) => {
          const r = useRimelightSettings.getState()
          return builtinSongUrl(s, {
            mediaCache: useAppStore.getState().pages.mediaCacheEnabled,
            maxBitRate: r.maxBitRate,
            streamFormat: r.streamFormat,
          })
        },
        prepare: (el, s) =>
          graphRef.current?.setReplayGain(el, replayGainFactor(s)),
        speed: () => useAudioFx.getState().speed,
      }),
    [],
  )
  const elements = useMemo(() => element.elements, [element])
  const graph = useSongGraph(elements, !replayGainError)
  graphRef.current = graph

  // Latest handlers without re-subscribing.
  const handlers = useRef({
    onPlay,
    onPause,
    onLoadedMetadata,
    onTimeUpdate,
    onEnded,
    onLoadStart,
  })
  handlers.current = {
    onPlay,
    onPause,
    onLoadedMetadata,
    onTimeUpdate,
    onEnded,
    onLoadStart,
  }

  const handleSongError = useCallback(async () => {
    const audio = element.element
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
      !replayGainError &&
      (await serverAnswers()) &&
      !(await serverAllowsCors(audio.src))
    ) {
      setAudioGraphFallback(true)
      setReplayGainError(true)
      window.location.reload()
      return
    }
    const failed = element.song
    if (!failed) return
    handlePlaybackError(failed.id, () => {
      // load() pauses a playing element (and the store with it).
      const wasPlaying = usePlayerStore.getState().playerState.isPlaying
      element.reload()
      if (wasPlaying) {
        usePlayerStore.getState().actions.setPlayingState(true)
        element.play().catch(() => undefined)
      }
    })
  }, [element, replayGainError, setReplayGainError])

  const errorRef = useRef(handleSongError)
  errorRef.current = handleSongError

  // Both elements in the page (hidden); the playing one carries the test id
  // (queue-sync reads it, like the single element before).
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    for (const el of element.elements) host.appendChild(el)
    const mark = () => {
      for (const el of element.elements) {
        const id = el === element.element ? testId : `${testId}-next`
        if (el.dataset.testid !== id) el.dataset.testid = id
      }
    }
    mark()
    ;(audioRef as MutableRefObject<unknown>).current = element
    const on = (name: string, fn: () => void) => {
      element.addEventListener(name, fn)
      return () => element.removeEventListener(name, fn)
    }
    const offs = [
      on('play', () => handlers.current.onPlay?.()),
      on('pause', () => handlers.current.onPause?.()),
      on('loadedmetadata', () => {
        mark()
        handlers.current.onLoadedMetadata?.()
      }),
      on('timeupdate', () => handlers.current.onTimeUpdate?.()),
      on('ended', () => handlers.current.onEnded?.()),
      on('loadstart', () => handlers.current.onLoadStart?.()),
      on('error', () => errorRef.current()),
    ]
    // The progress bars and lyrics follow the playing element (0.7.1).
    const offClock = followMedia(element)
    return () => {
      offClock()
      for (const off of offs) off()
      element.detach()
      for (const el of element.elements) el.remove()
      if ((audioRef as MutableRefObject<unknown>).current === element) {
        ;(audioRef as MutableRefObject<unknown>).current = null
      }
    }
  }, [audioRef, element, testId])

  // Cross-origin audio for the graph (EQ, ReplayGain, visualizer), unless the
  // server refuses it. Before the source is set.
  element.crossOrigin = replayGainError ? null : 'anonymous'

  useEffect(() => {
    element.loop = loop
  }, [element, loop])

  // The song (by id: a new _cb token for the playing song is no reload).
  useEffect(() => {
    element.setSong(song, src)
    if (usePlayerStore.getState().playerState.isPlaying) {
      graph
        .resume()
        .then(() => element.play())
        .catch((error) => {
          if ((error as DOMException)?.name === 'AbortError') return
          if (element.error) return
          logger.error('Audio playback failed', error)
          errorRef.current()
        })
    }
  }, [element, song, src, graph])

  useEffect(() => {
    async function apply() {
      try {
        if (isPlaying) {
          await graph.resume()
          await element.play()
        } else {
          element.pause()
        }
      } catch (error) {
        // play() is interrupted when the song changes quickly; not an error.
        if ((error as DOMException)?.name === 'AbortError') return
        // The source failed: the element's error event handles it.
        if (element.error) return
        logger.error('Audio playback failed', error)
        errorRef.current()
      }
    }
    apply()
  }, [element, graph, isPlaying])

  // Volume: a node after both ReplayGain nodes (the elements' own volume is
  // set by the player as before).
  useEffect(() => {
    graph.setVolume(volume / 100)
  }, [graph, volume])

  // ReplayGain of the playing song when the settings change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: settings changes re-apply
  useEffect(() => {
    if (element.song)
      graph.setReplayGain(element.element, replayGainFactor(element.song))
  }, [
    element,
    graph,
    replayGainEnabled,
    replayGainType,
    replayGainPreAmp,
    replayGainDefaultGain,
  ])

  // Playback speed (pitch is preserved by the browser).
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-apply when the source changes
  useEffect(() => {
    element.defaultPlaybackRate = speed
    element.playbackRate = speed
  }, [element, speed, src])

  // The next song is prepared near the end; a queue edit changes it.
  useEffect(() => {
    const check = () => element.maybePreload()
    const offs = [
      usePlayerStore.subscribe(check),
      useRimelightSettings.subscribe(check),
      useSleepTimer.subscribe(check),
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [element])

  return <span ref={hostRef} hidden data-html-song-player="" />
}
