import clamp from 'lodash/clamp'
import { subsonic } from '@/service/subsonic'
import { useSleepTimer } from '@/store/audio-fx.store'
import { volumeIsFixed } from '@/store/bitperfect.store'
import { rememberLikes } from '@/store/likes.store'
import { showPanel, usePanelsStore } from '@/store/panels.store'
import { usePlayerSettingsStore } from '@/store/player-settings.store'
import {
  LoopState,
  type PlaybackError,
  type PlaybackSource,
} from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import type { RemovedEntry } from '@/utils/queue-entries'
import {
  addLast,
  addNext,
  EMPTY_QUEUE,
  moveEntry,
  newQueue,
  onlySong,
  type Queue,
  reorder,
  sameSongs,
  songAt,
  toggleShuffled,
  withEntryBack,
  withoutEntry,
  withoutSong,
  withoutSongs,
  withSongChanged,
} from './queue-rules'
import {
  change,
  queueState,
  together,
  usePlaybackStore,
  usePositionStore,
  useQueueStore,
} from './stores'

/**
 * Everything that can happen to the queue, the position and what plays
 * (0.8.0). Screens, shortcuts, media keys, the tray, "Continue here" and both
 * engines all call these; nobody else writes to the stores. Each command is
 * one change, also when it touches the queue and the position together.
 */

const queue = () => useQueueStore.getState()
const playback = () => usePlaybackStore.getState()

const put = (q: Queue, source?: PlaybackSource | null) =>
  change(
    useQueueStore,
    source === undefined ? queueState(q) : { ...queueState(q), source },
  )

/** Another song, or the same from its start: counted as a new listen. */
const newListen = () => {
  change(usePlaybackStore, { announced: false, listened: false })
  change(usePositionStore, { accumulated: 0 })
}

const rewind = () => change(usePositionStore, { progress: 0 })

// ---------------------------------------------------------------- the queue

export const setSongList = (
  songs: ISong[],
  index: number,
  shuffle = false,
  source: PlaybackSource | null = null,
) =>
  together(() => {
    const q = queue()
    const equal = sameSongs(q.currentList, songs)
    const moved = q.currentSongIndex !== index
    newListen()
    if (!equal || moved) rewind()
    // The same songs, another one of them: the queue stays as it is.
    if (equal && moved && !shuffle)
      put({ ...q, currentSongIndex: index }, source)
    else put(newQueue(songs, index, shuffle), source)
    setPlayingState(true)
  })

export const playSong = (song: ISong) =>
  together(() => {
    if (checkActiveSong(song.id) && !playback().isPlaying) {
      setPlayingState(true)
      return
    }
    newListen()
    rewind()
    put(onlySong(song), null)
    setPlayingState(true)
  })

/** "Play next"; with nothing queued it just plays the songs. */
export const setNextOnQueue = (songs: ISong[]) => {
  const q = queue()
  if (songAt(q)) put(addNext(q, songs), null)
  else if (songs.length) setSongList(songs, 0)
}

/** "Add to queue"; with nothing queued it just plays the songs. */
export const setLastOnQueue = (songs: ISong[], keepSource = false) => {
  const q = queue()
  if (songAt(q)) put(addLast(q, songs), keepSource ? undefined : null)
  else if (songs.length) setSongList(songs, 0)
}

export const replaceQueueOrder = (order: (songs: ISong[]) => ISong[]) =>
  put(reorder(queue(), order))

export const moveInQueue = (from: number, to: number) => {
  const next = moveEntry(queue(), from, to)
  if (next) put(next, null)
}

/** Empties the queue but keeps the song that is playing. */
export const clearQueue = () => {
  const { currentList } = queue()
  const song = songAt(queue())
  // Nothing playing, or only the playing song left: clear everything (this
  // is how you stop the queue).
  if (!song || currentList.length <= 1) clearPlayerState()
  else put(onlySong(song), null)
}

/** Nothing is left: no queue, nothing plays, the panels close. */
export const clearPlayerState = () =>
  together(() => {
    put(EMPTY_QUEUE, null)
    change(usePlaybackStore, {
      isPlaying: false,
      loopState: LoopState.Off,
      duration: 0,
    })
    newListen()
    rewind()
    showPanel(null)
    usePanelsStore.setState({ isFullscreen: false })
  })

/** Every copy of a song goes. */
export const removeSongFromQueue = (id: string) =>
  together(() => {
    const { queue: next, wasCurrent } = withoutSong(queue(), id)
    if (!next.currentList.length) {
      clearPlayerState()
      return
    }
    if (wasCurrent) rewind()
    put(next)
  })

/** Songs that can't be played any more go (another server: queue-server.ts). */
export const dropSongs = (gone: (song: ISong) => boolean) =>
  together(() => {
    const q = queue()
    const next = withoutSongs(q, gone)
    if (next === q) return
    if (!next.currentList.length) {
      clearPlayerState()
      return
    }
    if (songAt(next) !== songAt(q)) {
      setPlayingState(false)
      rewind()
      newListen()
    }
    put(next, null)
  })

/** One entry goes; the next song goes on if it was playing. */
export const removeQueueEntry = (
  queueKey: string,
): RemovedEntry<ISong> | null =>
  together(() => {
    const result = withoutEntry(queue(), queueKey)
    if (!result) return null
    if (!result.queue.currentList.length) {
      clearPlayerState()
      return result.removed
    }
    if (result.wasCurrent) {
      rewind()
      newListen()
    }
    put(result.queue)
    // The last song was playing: nothing follows it, so the one before it is
    // selected but doesn't start by itself.
    if (result.wasCurrent && result.wasLast) setPlayingState(false)
    return result.removed
  })

/**
 * Puts it back; false when the queue was edited since. Only the queue: the
 * position and whether it is paused stay. A queue that was empty comes back
 * paused (clearPlayerState).
 */
export const restoreQueueEntry = (removed: RemovedEntry<ISong>) => {
  const next = withEntryBack(queue(), removed)
  if (!next) return false
  put(next)
  return true
}

export const setSongRatingInQueue = (id: string, userRating: number) =>
  put(withSongChanged(queue(), id, (song) => ({ ...song, userRating })))

/** Liked or rated on another device: the queue and the player show it. */
export const songsChangedElsewhere = (
  songs: { id: string; starred: string | null; rating: number }[],
) => {
  const mine = new Set(queue().originalList.map((s) => s.id))
  let q: Queue = queue()
  for (const { id, starred, rating } of songs)
    if (mine.has(id))
      q = withSongChanged(q, id, (song) => ({
        ...song,
        starred: starred ?? undefined,
        userRating: rating,
      }))
  put(q)
}

/**
 * Likes songs, or no longer, in one request. Then every heart shows it: in the
 * lists, the queue and the players. False: nothing changed, and it was said why.
 * The answer may come after a skip or a new queue, so everything goes by the id.
 */
export const likeSongs = async (ids: string[], on: boolean) => {
  if (!(await subsonic.star.saveAll(ids, on))) return false
  rememberLikes(ids, on)
  const starred = on ? new Date().toISOString() : undefined
  put(withSongChanged(queue(), new Set(ids), (song) => ({ ...song, starred })))
  return true
}

export const starCurrentSong = async () => {
  const { currentSong } = queue()
  if (!currentSong.id) return false
  return likeSongs([currentSong.id], typeof currentSong.starred !== 'string')
}

// ---------------------------------------------------------------- which song

export const hasNextSong = () => {
  const { currentList, currentSongIndex } = queue()
  return currentSongIndex + 1 < currentList.length
}
export const hasPrevSong = () => queue().currentSongIndex > 0
export const isPlayingOneSong = () => queue().currentList.length === 1
export const checkActiveSong = (id: string) => queue().currentSong.id === id

const goTo = (index: number) => {
  rewind()
  newListen()
  put({ ...queue(), currentSongIndex: index })
}

export const playNextSong = () =>
  together(() => {
    if (hasNextSong()) goTo(queue().currentSongIndex + 1)
    else if (playback().loopState === LoopState.All) goTo(0)
    else newListen()
  })

export const playPrevSong = () =>
  together(() => {
    if (hasPrevSong()) goTo(queue().currentSongIndex - 1)
  })

export const toggleShuffle = () => {
  const q = queue()
  const next = toggleShuffled(q)
  if (next !== q) put(next)
}

export const toggleLoop = () =>
  usePlaybackStore.setState(({ loopState }) => ({
    loopState: (loopState + 1) % (Object.keys(LoopState).length / 2),
  }))

/** The song is over (told by the engine). */
export const handleSongEnded = () =>
  together(() => {
    const more = hasNextSong() || playback().loopState === LoopState.All
    if (useSleepTimer.getState().until === 'track') {
      // Sleep timer "end of song": this song is over. The next one is
      // selected but doesn't start (not even for a moment).
      useSleepTimer.getState().set(null)
      if (!more) stopAtEnd()
      else {
        setPlayingState(false)
        playNextSong()
      }
    } else if (more) {
      playNextSong()
      setPlayingState(true)
    } else {
      // The queue stays: stopped on its last song, at the start.
      stopAtEnd()
    }
  })

// ---------------------------------------------------------------- playing

export const setPlayingState = (isPlaying: boolean) =>
  change(usePlaybackStore, { isPlaying })

export const togglePlayPause = () => setPlayingState(!playback().isPlaying)

/** The last song ended (or failed): stay on it, paused, at its start. */
export const stopAtEnd = () => {
  setPlayingState(false)
  rewind()
  // The engine is at the end of the song: back to its start, so Play plays
  // it again.
  const { element } = playback()
  if (!element) return
  try {
    element.currentTime = 0
  } catch {
    // Nothing loaded (a song that failed): nothing to rewind.
  }
}

export const setPlaybackError = (error: PlaybackError | null) =>
  change(usePlaybackStore, { error })

export const setProgress = (progress: number) =>
  change(usePositionStore, { progress })

export const setCurrentDuration = (duration: number) =>
  change(usePlaybackStore, { duration })

export const getCurrentProgress = () => usePositionStore.getState().progress

// ---------------------------------------------------------------- volume

export const setVolume = (volume: number) =>
  change(usePlaybackStore, { volume })

export const handleVolumeWheel = (isScrollingDown: boolean) => {
  const { min, max, wheelStep } = usePlayerSettingsStore.getState().volume
  const step = isScrollingDown ? -wheelStep : wheelStep
  setVolume(clamp(playback().volume + step, min, max))
}

/** The volume before it was muted; 0: not known. */
let loud = 0

/** Mutes, or goes back to the volume from before. Not with a fixed volume. */
export const toggleMute = () => {
  if (volumeIsFixed()) return
  const { volume } = playback()
  setVolume(volume ? 0 : loud || 100)
  loud = volume
}
