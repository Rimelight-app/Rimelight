import { getSongStreamUrl } from '@/api/httpClient'
import { followMedia } from '@/service/playback-clock'
import { notePlaybackProgress } from '@/service/playback-errors'
import { useAppStore } from '@/store/app.store'
import { useAudioFx, useSleepTimer } from '@/store/audio-fx.store'
import { isMpvSession } from '@/store/bitperfect.store'
import { usePlayerSettingsStore } from '@/store/player-settings.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { LoopState } from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import { logger } from '@/utils/logger'
import { m4aVersion, subscribeM4a } from '@/utils/m4a'
import { builtinSongUrl } from '@/utils/song-stream-url'
import {
  handleSongEnded,
  setCurrentDuration,
  setPlayingState,
  setProgress,
} from './commands'
import { HtmlDriver } from './html-driver'
import { MpvDriver } from './mpv-driver'
import { songAt } from './queue-rules'
import {
  change,
  onPlayback,
  usePlaybackStore,
  usePositionStore,
  useQueueStore,
} from './stores'

/**
 * What the two engines have in common: the few commands this file gives, and
 * a media element (an <audio> or mpv's stand-in) whose events say how it goes.
 */
export interface Driver {
  readonly element: HTMLAudioElement
  setLoop(loop: boolean): void
  /** Another song, or the same one from another address. */
  setSong(song: ISong, url: string, playing: boolean): void
  /** The same song, a new object (liked, rated). */
  noteSong(song: ISong): void
  setPlaying(playing: boolean): void
  setVolume(volume: number): void
  setSpeed(speed: number): void
  /** ReplayGain settings changed. */
  applyGain(): void
  /** The queue or a setting changed: the next song may be another one. */
  checkNext(): void
  close(): void
}

/**
 * The one owner of the audio (0.8.0). It follows the stores and tells the
 * engine in use what to play; the engine's events come back as commands. It
 * lives outside the interface: no screen starts, stops or replaces it.
 */
let driver: Driver | null = null
let undo: (() => void)[] = []

/** What the driver was last told. */
let told = {
  song: undefined as ISong | undefined,
  url: '',
  playing: false,
  loop: false,
  volume: -1,
  speed: -1,
}

let lastUrl = { key: '', url: '' }

/**
 * The song's address. Built from what matters for it only: liking or rating
 * the playing song replaces its object in the queue, and a new address would
 * start it again.
 */
function urlOf(song: ISong): string {
  const mpv = isMpvSession()
  const { mediaCacheEnabled } = useAppStore.getState().pages
  const { maxBitRate, streamFormat } = useRimelightSettings.getState()
  const key = JSON.stringify([
    song.id,
    song.bitRate,
    song.suffix,
    mpv,
    mediaCacheEnabled,
    maxBitRate,
    streamFormat,
    // An .m4a that failed as the original is asked for converted on the
    // retry (utils/m4a.ts): a new address for the same song.
    m4aVersion(),
  ])
  if (key === lastUrl.key) return lastUrl.url
  const url = mpv
    ? // The original file (bit-perfect needs it untouched).
      getSongStreamUrl(song.id, '0', 'raw')
    : builtinSongUrl(song, {
        mediaCache: mediaCacheEnabled,
        maxBitRate,
        streamFormat,
      })
  lastUrl = { key, url }
  return url
}

function open() {
  const made: Driver = isMpvSession() ? new MpvDriver() : new HtmlDriver()
  driver = made
  told = {
    song: undefined,
    url: '',
    playing: false,
    loop: false,
    // mpv has its device's own level: only a move of the slider changes it.
    volume: isMpvSession() ? usePlaybackStore.getState().volume : -1,
    speed: -1,
  }
  const { element } = made
  const on = (name: string, fn: () => void) => {
    element.addEventListener(name, fn)
    undo.push(() => element.removeEventListener(name, fn))
  }
  // The element's word, unless it has been told something else since.
  on('play', () => {
    if (element.paused) return
    told.playing = true
    setPlayingState(true)
  })
  on('pause', () => {
    if (!element.paused) return
    told.playing = false
    setPlayingState(false)
  })
  on('loadedmetadata', readDuration)
  on('timeupdate', readPosition)
  on('ended', () => {
    // It stands still now: "play" starts it again, also the same song.
    told.playing = false
    handleSongEnded()
  })
  // The progress bars and lyrics follow the playing element (0.7.1).
  undo.push(followMedia(element))
  change(usePlaybackStore, { element })
}

function close() {
  for (const off of undo) off()
  undo = []
  driver?.close()
  driver = null
  change(usePlaybackStore, { element: null })
}

function readDuration() {
  if (!driver) return
  const { element } = driver
  const seconds = Math.floor(element.duration)
  const { currentSong } = useQueueStore.getState()
  if (seconds !== Number.POSITIVE_INFINITY) setCurrentDuration(seconds)
  else if (currentSong.duration) setCurrentDuration(currentSong.duration)
  // A song that was playing when the app closed goes on from there.
  element.currentTime = usePositionStore.getState().progress
}

function readPosition() {
  if (!driver) return
  const { element } = driver
  // Without a song in it, it says 0: a source that is just being loaded, or
  // one that failed. The place stays, Play goes on from there (0.8.0).
  if (element.readyState === 0) return
  setProgress(Math.floor(element.currentTime))
  // A song is really playing: ends a failure streak (and its pill state).
  const { currentSong } = useQueueStore.getState()
  if (currentSong.id && element.currentTime > 0)
    notePlaybackProgress(currentSong.id)
}

/** Brings the driver in line with the stores. */
function follow() {
  const song = songAt(useQueueStore.getState())
  if (!song) {
    if (driver) close()
    return
  }
  if (!driver) open()
  const d = driver
  if (!d) return
  const { isPlaying, loopState, volume } = usePlaybackStore.getState()
  const { speed } = useAudioFx.getState()
  const loop = loopState === LoopState.One
  const url = urlOf(song)

  if (loop !== told.loop) {
    told.loop = loop
    d.setLoop(loop)
  }
  if (song.id !== told.song?.id || url !== told.url) {
    told.song = song
    told.url = url
    told.playing = isPlaying
    d.setSong(song, url, isPlaying)
    // A new source starts at normal speed.
    told.speed = -1
  } else {
    if (song !== told.song) {
      told.song = song
      d.noteSong(song)
    }
    if (isPlaying !== told.playing) {
      told.playing = isPlaying
      d.setPlaying(isPlaying)
    }
  }
  if (volume !== told.volume) {
    told.volume = volume
    d.setVolume(volume / 100)
  }
  if (speed !== told.speed) {
    told.speed = speed
    d.setSpeed(speed)
  }
  d.checkNext()
}

/**
 * Follows once per task: two skips in one moment load one song, the last. An
 * engine that went on to the next song by itself has already said so when
 * this runs.
 */
let due = false
function followSoon() {
  if (due) return
  due = true
  queueMicrotask(() => {
    due = false
    try {
      follow()
    } catch (error) {
      logger.error('[engine]', error)
    }
  })
}

let started = false

export function startEngine() {
  if (started) return
  started = true
  onPlayback(followSoon)
  useAudioFx.subscribe(followSoon)
  useRimelightSettings.subscribe(followSoon)
  useSleepTimer.subscribe(followSoon)
  useAppStore.subscribe((s) => s.pages.mediaCacheEnabled, followSoon)
  subscribeM4a(followSoon)
  usePlayerSettingsStore.subscribe(
    (s) => s.replayGain.values,
    () => driver?.applyGain(),
  )
  followSoon()
}
