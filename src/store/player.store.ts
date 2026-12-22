import { produce } from 'immer'
import clamp from 'lodash/clamp'
import merge from 'lodash/merge'
import omit from 'lodash/omit'
import {
  createJSONStorage,
  devtools,
  persist,
  type PersistStorage,
  StateStorage,
  type StorageValue,
  subscribeWithSelector,
} from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'
import { scrobble } from '@/service/scrobble'
import { subsonic } from '@/service/subsonic'
import {
  IPlayerContext,
  ISongList,
  LoopState,
  PlaybackSourceType,
} from '@/types/playerContext'
import { ISong } from '@/types/responses/song'
import { isAudioGraphFallbackActive } from '@/utils/audio-graph-fallback'
import { areSongListsEqual } from '@/utils/compareSongLists'
import { isDesktop } from '@/utils/desktop'
import { discordRpc } from '@/utils/discordRpc'
import {
  freshEntries,
  matchKeys,
  removeEntry,
  restoreEntry,
  withKeys,
} from '@/utils/queue-entries'
import {
  addNextSongList,
  moveItem,
  movedIndex,
  placeAfterCurrent,
  placeAtEnd,
  shuffleSongList,
} from '@/utils/songListFunctions'
import { useSleepTimer } from './audio-fx.store'
import { idbStorage } from './idb'

const miniStores = {
  songlist: 'player_songlist',
}

const blurSettings = {
  min: 20,
  max: 100,
  step: 10,
}

// Read while the store loads (persist's merge), so defined before it.
const PROGRESS_KEY = 'player_progress'
const PROGRESS_SAVE_MS = 4000

type SavedProgress = { progress: number; accumulated: number; savedAt: number }

/**
 * The position as 0.7.0 and older read it (in this store, playerProgress and
 * listenTime), so going back to an older version still resumes the song. It
 * changes only when playback stops or starts, on a seek, a song change and
 * when the app closes, so the store is not written every second for it.
 */
let resumeForOlder = { progress: 0, accumulated: 0 }

function parseProgress(text: string | null | undefined): SavedProgress | null {
  try {
    const v = JSON.parse(text ?? 'null')
    if (v && Number.isFinite(v.progress))
      return {
        progress: Math.max(0, v.progress),
        accumulated: Number.isFinite(v.accumulated) ? v.accumulated : 0,
        savedAt: Number.isFinite(v.savedAt) ? v.savedAt : 0,
      }
  } catch {
    /* nothing saved */
  }
  return null
}

/** The newest of the desktop's file (see saveProgressNow) and localStorage. */
function readSavedProgress(): SavedProgress | null {
  let fromFile: SavedProgress | null = null
  try {
    fromFile = parseProgress(window.api?.progress?.load?.())
  } catch {
    /* the web build, or an older main process */
  }
  const fromStorage = parseProgress(localStorage.getItem(PROGRESS_KEY))
  if (!fromFile) return fromStorage
  if (!fromStorage) return fromFile
  return fromFile.savedAt >= fromStorage.savedAt ? fromFile : fromStorage
}

/**
 * localStorage for the persisted store that skips a write when nothing that
 * is saved changed (0.7.1): persist writes the whole store on every change,
 * also of the parts it doesn't save (the progress, every second).
 */
const lastWritten = new Map<string, string>()
const dedupedStorage: StateStorage = {
  getItem: (name) => {
    const v = localStorage.getItem(name)
    if (v !== null) lastWritten.set(name, v)
    return v
  },
  setItem: (name, value) => {
    if (lastWritten.get(name) === value) return
    localStorage.setItem(name, value)
    lastWritten.set(name, value)
  },
  removeItem: (name) => {
    lastWritten.delete(name)
    localStorage.removeItem(name)
  },
}

// The store uses Immer. These three immutable branches and the compatibility
// checkpoint are the only inputs to the durable snapshot. A progress tick
// changes none of them. Never retain the queue or its artwork in this cache.
function projectPlayer(state: IPlayerContext) {
  const appStore = omit(state, [
    'songlist',
    'actions',
    'playerState.isPlaying',
    'playerState.audioPlayerRef',
    'playerState.playbackError',
    'playerState.mainDrawerState',
    'playerState.queueState',
    'playerState.lyricsState',
    'fullscreen.isFullscreen',
    'settings.colors.bigPlayer.blur.settings',
    // Saved on their own (player_progress, below): they change every
    // second while playing, and the whole store was written each time.
    'playerProgress',
    'listenTime',
  ])

  return {
    ...appStore,
    playerProgress: { progress: resumeForOlder.progress },
    listenTime: { accumulated: resumeForOlder.accumulated },
  }
}

type PlayerSnapshot = ReturnType<typeof projectPlayer>
let cached:
  | {
      player: IPlayerContext['playerState']
      fullscreen: IPlayerContext['fullscreen']
      settings: IPlayerContext['settings']
      resume: typeof resumeForOlder
      snapshot: PlayerSnapshot
    }
  | undefined

function playerSnapshot(state: IPlayerContext) {
  const { playerState: player, fullscreen, settings } = state
  if (
    cached &&
    cached.player === player &&
    cached.fullscreen === fullscreen &&
    cached.settings === settings &&
    cached.resume === resumeForOlder
  )
    return cached.snapshot
  const snapshot = projectPlayer(state)
  cached = { player, fullscreen, settings, resume: resumeForOlder, snapshot }
  return snapshot
}

// The underlying storage is synchronous. Only skip a serialization after
// a successful write, and invalidate on removal or profile rehydration.
const json = createJSONStorage<PlayerSnapshot>(() => dedupedStorage)
let written: StorageValue<PlayerSnapshot> | undefined
const playerStorage: PersistStorage<PlayerSnapshot> | undefined = json && {
  getItem(name) {
    written = undefined
    return json.getItem(name)
  },
  setItem(name, value) {
    if (written?.state === value.state && written.version === value.version)
      return
    json.setItem(name, value)
    written = value
  },
  removeItem(name) {
    written = undefined
    return json.removeItem(name)
  },
}

/** The entry's index: by its key, else (an older queue) by the song. */
function entryIndex(list: ISong[], entry: ISong | undefined) {
  if (!entry) return -1
  const byKey = entry.queueKey
    ? list.findIndex((s) => s.queueKey === entry.queueKey)
    : -1
  return byKey >= 0 ? byKey : list.findIndex((s) => s.id === entry.id)
}

/** A saved queue with keys on its entries (0.7.4 and older had none). */
function keyedSongList(saved: ISongList): ISongList {
  if (saved.currentList?.every((s) => s.queueKey)) return saved
  const currentList = withKeys(saved.currentList ?? [])
  return {
    ...saved,
    currentList,
    originalList: matchKeys(currentList, saved.originalList ?? []),
    shuffledList: matchKeys(currentList, saved.shuffledList ?? []),
  }
}

export const usePlayerStore = createWithEqualityFn<IPlayerContext>()(
  subscribeWithSelector(
    persist(
      devtools(
        immer((set, get) => ({
          songlist: {
            shuffledList: [],
            originalList: [],
            originalSongIndex: 0,
            currentSong: {} as ISong,
            currentList: [],
            currentSongIndex: 0,
            radioList: [],
            podcastList: [],
            podcastListProgresses: [],
          },
          playerState: {
            isPlaying: false,
            loopState: LoopState.Off,
            isShuffleActive: false,
            isSongStarred: false,
            volume: 100,
            currentDuration: 0,
            mediaType: 'song',
            audioPlayerRef: null,
            mainDrawerState: false,
            queueState: false,
            lyricsState: false,
            hasSyncedTheCurrentTrack: false,
            hasScrobbledTheCurrentTrack: false,
            currentPlaybackRate: 1,
            hasPrev: false,
            hasNext: false,
            playbackContext: {
              isSourceModified: false,
              source: null,
            },
            playbackError: null,
          },
          fullscreen: {
            isFullscreen: false,
            setIsFullscreen: (value) => {
              set((state) => {
                state.fullscreen.isFullscreen = value
              })
            },
            reset: () => {
              set((state) => {
                state.fullscreen.isFullscreen = false
              })
            },
          },
          playerProgress: {
            progress: 0,
          },
          listenTime: {
            accumulated: 0,
          },
          settings: {
            privacy: {
              lrclib: {
                // Rimelight: lyrics come from your server; online lookup is opt-in.
                enabled: false,
                setEnabled(value) {
                  set((state) => {
                    state.settings.privacy.lrclib.enabled = value
                  })
                },
                customUrlEnabled: false,
                setCustomUrlEnabled(value) {
                  set((state) => {
                    state.settings.privacy.lrclib.customUrlEnabled = value
                  })
                },
                customUrl: 'https://lrclib.net',
                setCustomUrl(value) {
                  set((state) => {
                    state.settings.privacy.lrclib.customUrl = value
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
                  state.settings.fullscreen.autoFullscreenEnabled = value
                })
              },
            },
            lyrics: {
              preferSyncedLyrics: true,
              setPreferSyncedLyrics: (value) => {
                set((state) => {
                  state.settings.lyrics.preferSyncedLyrics = value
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
                    state.settings.replayGain.values.enabled = value
                  })
                },
                setReplayGainType: (value) => {
                  set((state) => {
                    state.settings.replayGain.values.type = value
                  })
                },
                setReplayGainPreAmp: (value) => {
                  set((state) => {
                    state.settings.replayGain.values.preAmp = value
                  })
                },
                setReplayGainError: (value) => {
                  set((state) => {
                    state.settings.replayGain.values.error = value
                  })
                },
                setReplayGainDefaultGain: (value) => {
                  set((state) => {
                    state.settings.replayGain.values.defaultGain = value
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
          },
          actions: {
            setSongList: (
              songs,
              index,
              shuffle = false,
              playbackSource = null,
            ) => {
              const { currentList, currentSongIndex } = get().songlist
              const songlist = withKeys(songs)

              const listsAreEqual = areSongListsEqual(currentList, songlist)
              const songHasChanged = currentSongIndex !== index

              get().actions.resetAccumulatedTime()
              get().actions.setHasSyncedTheCurrentTrack(false)
              get().actions.setHasScrobbledTheCurrentTrack(false)

              set((state) => {
                state.playerState.playbackContext.source = playbackSource
              })

              if (!listsAreEqual || (listsAreEqual && songHasChanged)) {
                get().actions.resetProgress()
              }

              if (listsAreEqual && songHasChanged && !shuffle) {
                set((state) => {
                  state.playerState.isPlaying = true
                  state.songlist.currentSongIndex = index
                })
                return
              }

              set((state) => {
                state.songlist.originalList = songlist
                state.songlist.originalSongIndex = index
                state.playerState.mediaType = 'song'
                state.songlist.radioList = []
                state.songlist.podcastList = []
              })

              if (shuffle) {
                const shuffledList = shuffleSongList(songlist, index, true)

                set((state) => {
                  state.songlist.shuffledList = shuffledList
                  state.songlist.currentList = shuffledList
                  state.songlist.currentSongIndex = 0
                  state.playerState.isShuffleActive = true
                  state.playerState.isPlaying = true
                })
              } else {
                set((state) => {
                  state.songlist.currentList = songlist
                  state.songlist.currentSongIndex = index
                  state.playerState.isShuffleActive = false
                  state.playerState.isPlaying = true
                })
              }
            },
            setCurrentSong: () => {
              const { currentList, currentSongIndex } = get().songlist

              if (currentList.length > 0) {
                set((state) => {
                  state.songlist.currentSong = currentList[currentSongIndex]
                })
              }
            },
            playSong: (picked) => {
              const [song] = withKeys([picked])
              const { isPlaying } = get().playerState
              const songIsAlreadyPlaying = get().actions.checkActiveSong(
                song.id,
              )
              if (songIsAlreadyPlaying && !isPlaying) {
                set((state) => {
                  state.playerState.isPlaying = true
                })
              } else {
                get().actions.resetProgress()
                get().actions.resetAccumulatedTime()
                get().actions.setHasSyncedTheCurrentTrack(false)
                get().actions.setHasScrobbledTheCurrentTrack(false)
                set((state) => {
                  state.playerState.mediaType = 'song'
                  state.songlist.currentList = [song]
                  state.songlist.currentSongIndex = 0
                  // Keep the other lists in step, or toggling shuffle later
                  // swaps back to a stale queue without this song.
                  state.songlist.originalList = [song]
                  state.songlist.originalSongIndex = 0
                  state.songlist.shuffledList = []
                  state.playerState.isShuffleActive = false
                  state.playerState.isPlaying = true
                  state.songlist.radioList = []
                  state.songlist.podcastList = []
                  state.playerState.playbackContext.source = null
                })
              }
            },
            setNextOnQueue: (list) => {
              const { currentList, currentSongIndex } = get().songlist
              const { mediaType } = get().playerState
              const current = currentList[currentSongIndex]

              // Nothing queued: just play the songs.
              if (mediaType !== 'song' || !current) {
                if (list.length) get().actions.setSongList(list, 0)
                return
              }

              // The same new keys in the queue and its unshuffled order.
              const added = freshEntries(list)
              get().actions.replaceQueueOrder((songs) =>
                placeAfterCurrent(songs, current.id, added),
              )
              set((state) => {
                state.playerState.playbackContext.source = null
              })
            },
            setLastOnQueue: (list, keepSource = false) => {
              const { currentList, currentSongIndex } = get().songlist
              const { mediaType } = get().playerState
              const current = currentList[currentSongIndex]

              if (mediaType !== 'song' || !current) {
                if (list.length) get().actions.setSongList(list, 0)
                return
              }

              // The same new keys in the queue and its unshuffled order.
              const added = freshEntries(list)
              get().actions.replaceQueueOrder((songs) =>
                placeAtEnd(songs, current.id, added),
              )
              if (!keepSource) {
                set((state) => {
                  state.playerState.playbackContext.source = null
                })
              }
            },
            replaceQueueOrder: (reorder) => {
              const { currentList, originalList, currentSongIndex } =
                get().songlist
              const current = currentList[currentSongIndex]
              if (!current) return

              const nextCurrent = reorder(currentList)
              const nextOriginal = reorder(originalList)
              const index = entryIndex(nextCurrent, current)
              const originalIndex = entryIndex(nextOriginal, current)

              set((state) => {
                state.songlist.currentList = nextCurrent
                state.songlist.originalList = nextOriginal
                state.songlist.currentSongIndex = Math.max(0, index)
                state.songlist.originalSongIndex = Math.max(0, originalIndex)
              })
            },
            moveInQueue: (from, to) => {
              const { currentList, currentSongIndex } = get().songlist
              if (
                from === to ||
                from < 0 ||
                to < 0 ||
                from >= currentList.length ||
                to >= currentList.length
              ) {
                return
              }
              const nextCurrent = moveItem(currentList, from, to)
              // By position (0.7.4): the same song can be in the queue twice.
              const index = movedIndex(currentSongIndex, from, to)

              set((state) => {
                state.songlist.currentList = nextCurrent
                state.songlist.currentSongIndex = Math.max(0, index)
                // Without shuffle the original order is the queue itself.
                if (!state.playerState.isShuffleActive) {
                  state.songlist.originalList = nextCurrent
                  state.songlist.originalSongIndex = Math.max(0, index)
                }
                state.playerState.playbackContext.source = null
              })
            },
            setPlayRadio: (list, index) => {
              const { mediaType } = get().playerState
              const { radioList, currentSongIndex } = get().songlist

              if (
                mediaType === 'radio' &&
                radioList.length > 0 &&
                list[index].id === radioList[currentSongIndex].id
              ) {
                set((state) => {
                  state.playerState.isPlaying = true
                })
                return
              }

              get().actions.clearPlayerState()
              set((state) => {
                state.playerState.mediaType = 'radio'
                state.songlist.radioList = list
                state.songlist.currentSongIndex = index
                state.playerState.isPlaying = true
              })
            },
            setPlayPodcast: (list, index, progress) => {
              const { mediaType } = get().playerState
              const { podcastList, currentSongIndex } = get().songlist

              if (
                mediaType === 'podcast' &&
                podcastList.length > 0 &&
                list[index].id === podcastList[currentSongIndex].id
              ) {
                set((state) => {
                  state.playerState.isPlaying = true
                })
                return
              }

              get().actions.clearPlayerState()
              set((state) => {
                state.playerState.mediaType = 'podcast'
                state.songlist.podcastList = list
                state.songlist.currentSongIndex = index
                state.playerState.isPlaying = true
                state.songlist.podcastListProgresses[index] = progress
              })
            },
            setUpdatePodcastProgress: (progress) => {
              const { mediaType } = get().playerState
              if (mediaType !== 'podcast') return

              const { currentSongIndex } = get().songlist

              set((state) => {
                state.songlist.podcastListProgresses[currentSongIndex] =
                  progress
              })
            },
            getCurrentPodcastProgress: () => {
              const { mediaType } = get().playerState
              if (mediaType !== 'podcast') return 0

              const { podcastListProgresses, currentSongIndex } = get().songlist

              return podcastListProgresses[currentSongIndex] ?? 0
            },
            setNextPodcast: (episode, progress) => {
              const { podcastList, currentSongIndex } = get().songlist

              const currentListIds = new Set(
                podcastList.map((episode) => episode.id),
              )
              if (currentListIds.has(episode.id)) {
                return
              }

              const newPodcastList = addNextSongList(
                currentSongIndex,
                podcastList,
                [episode],
              )

              const nextIndex = currentSongIndex + 1

              set((state) => {
                state.songlist.podcastList = newPodcastList
                state.playerState.mediaType = 'podcast'
                state.songlist.podcastListProgresses[nextIndex] = progress
              })

              const { isPlaying } = get().playerState

              if (!isPlaying) {
                get().actions.setPlayingState(true)
              }
            },
            setLastPodcast: (episode, progress) => {
              const { podcastList } = get().songlist

              const currentListIds = new Set(
                podcastList.map((episode) => episode.id),
              )
              if (currentListIds.has(episode.id)) {
                return
              }

              const newPodcastList = [...podcastList, episode]

              const lastIndex = newPodcastList.length - 1

              set((state) => {
                state.songlist.podcastList = newPodcastList
                state.playerState.mediaType = 'podcast'
                state.songlist.podcastListProgresses[lastIndex] = progress
              })

              const { isPlaying } = get().playerState

              if (!isPlaying) {
                get().actions.setPlayingState(true)
              }
            },
            setPlaybackError: (error) => {
              set((state) => {
                state.playerState.playbackError = error
              })
            },
            stopAtEnd: () => {
              get().actions.setPlayingState(false)
              get().actions.resetProgress()
              // The engine is at the end of the song: back to its start, so
              // Play plays it again.
              const element = get().playerState.audioPlayerRef
              if (element) {
                try {
                  element.currentTime = 0
                } catch {
                  // Nothing loaded (a song that failed): nothing to rewind.
                }
              }
            },
            setPlayingState: (status) => {
              set((state) => {
                state.playerState.isPlaying = status
              })
            },
            togglePlayPause: () => {
              set((state) => {
                state.playerState.isPlaying = !state.playerState.isPlaying
              })
            },
            toggleLoop: () => {
              const { loopState } = get().playerState

              // Cycles to the next state
              const newState =
                (loopState + 1) % (Object.keys(LoopState).length / 2)

              set((state) => {
                state.playerState.loopState = newState
              })
            },
            toggleShuffle: () => {
              const { isShuffleActive } = get().playerState
              const { currentList, currentSongIndex } = get().songlist

              const listLength = currentList.length
              const isPlayingOneOrLess = listLength <= 1
              const isPlayingLastSong = currentSongIndex === listLength - 1

              if (isPlayingOneOrLess || isPlayingLastSong) return

              if (isShuffleActive) {
                const index = entryIndex(
                  get().songlist.originalList,
                  currentList[currentSongIndex],
                )

                // The playing song is not in the original order (e.g. it was
                // added on its own): stay on the current list.
                if (index === -1) {
                  set((state) => {
                    state.playerState.isShuffleActive = false
                  })
                  return
                }

                set((state) => {
                  state.songlist.currentList = state.songlist.originalList
                  state.songlist.currentSongIndex = index
                  state.playerState.isShuffleActive = false
                })
              } else {
                const { currentList, currentSongIndex } = get().songlist
                const songListToShuffle = currentList.slice(currentSongIndex)
                const shuffledList = shuffleSongList(songListToShuffle, 0)

                set((state) => {
                  state.songlist.shuffledList = shuffledList
                  state.songlist.currentList = shuffledList
                  state.songlist.currentSongIndex = 0
                  state.playerState.isShuffleActive = true
                })
              }
            },
            playNextSong: () => {
              const { loopState } = get().playerState
              const {
                hasNextSong,
                resetProgress,
                playFirstSongInQueue,
                setHasSyncedTheCurrentTrack,
                setHasScrobbledTheCurrentTrack,
                resetAccumulatedTime,
              } = get().actions

              resetAccumulatedTime()
              setHasSyncedTheCurrentTrack(false)
              setHasScrobbledTheCurrentTrack(false)

              if (hasNextSong()) {
                resetProgress()
                set((state) => {
                  state.songlist.currentSongIndex += 1
                })
              } else if (loopState === LoopState.All) {
                resetProgress()
                playFirstSongInQueue()
              }
            },
            advanceGapless: () => {
              get().actions.playNextSong()
            },
            playPrevSong: () => {
              const {
                resetProgress,
                resetAccumulatedTime,
                setHasSyncedTheCurrentTrack,
                setHasScrobbledTheCurrentTrack,
              } = get().actions
              const hasPrevSong = get().actions.hasPrevSong()

              if (hasPrevSong) {
                resetProgress()
                resetAccumulatedTime()
                setHasSyncedTheCurrentTrack(false)
                setHasScrobbledTheCurrentTrack(false)

                set((state) => {
                  state.songlist.currentSongIndex -= 1
                })
              }
            },
            clearPlayerState: () => {
              set((state) => {
                state.songlist.originalList = []
                state.songlist.shuffledList = []
                state.songlist.currentList = []
                state.songlist.currentSong = {} as ISong
                state.songlist.radioList = []
                state.songlist.podcastList = []
                state.songlist.podcastListProgresses = []
                state.songlist.originalSongIndex = 0
                state.songlist.currentSongIndex = 0
                state.playerState.mediaType = 'song'
                state.playerState.isPlaying = false
                state.playerState.loopState = LoopState.Off
                state.playerState.isShuffleActive = false
                state.playerState.mainDrawerState = false
                state.playerState.queueState = false
                state.playerState.lyricsState = false
                state.playerState.hasSyncedTheCurrentTrack = false
                state.playerState.hasScrobbledTheCurrentTrack = false
                state.playerState.currentDuration = 0
                state.playerState.audioPlayerRef = null
                state.settings.colors.currentSongColor = null
                state.listenTime.accumulated = 0
                state.playerState.playbackContext.source = null
              })
            },
            clearQueue: () => {
              const { mediaType } = get().playerState
              const { currentList, currentSongIndex } = get().songlist
              const song = currentList[currentSongIndex]

              // Radio, podcasts, nothing playing, or only the playing song
              // left: clear everything (this is how you stop the queue).
              if (mediaType !== 'song' || !song || currentList.length <= 1) {
                get().actions.clearPlayerState()
                return
              }

              set((state) => {
                state.songlist.currentList = [song]
                state.songlist.originalList = [song]
                state.songlist.shuffledList = []
                state.songlist.currentSongIndex = 0
                state.songlist.originalSongIndex = 0
                state.playerState.isShuffleActive = false
                state.playerState.playbackContext.source = null
              })
            },
            setSongRatingInQueue: (id, rating) => {
              const apply = (list: ISong[]) =>
                list.some((s) => s.id === id)
                  ? list.map((s) =>
                      s.id === id ? { ...s, userRating: rating } : s,
                    )
                  : list

              set((state) => {
                state.songlist.currentList = apply(state.songlist.currentList)
                state.songlist.originalList = apply(state.songlist.originalList)
                state.songlist.shuffledList = apply(state.songlist.shuffledList)
              })
            },
            resetProgress: () => {
              set((state) => {
                state.playerProgress.progress = 0
              })
            },
            setProgress: (progress) => {
              // The engines report the time several times a second; the
              // store keeps whole seconds. Setting the same value again
              // still wrote the whole persisted store (0.7.1).
              if (get().playerProgress.progress === progress) return
              set((state) => {
                state.playerProgress.progress = progress
              })
            },
            setVolume: (volume) => {
              set((state) => {
                state.playerState.volume = volume
              })
            },
            handleVolumeWheel: (isScrollingDown) => {
              const { min, max, wheelStep } = get().settings.volume
              const { volume } = get().playerState

              if (isScrollingDown && volume === min) return
              if (!isScrollingDown && volume === max) return

              const volumeAdjustment = isScrollingDown ? -wheelStep : wheelStep
              const adjustedVolume = volume + volumeAdjustment
              const finalVolume = clamp(adjustedVolume, min, max)

              set((state) => {
                state.playerState.volume = finalVolume
              })
            },
            setCurrentDuration: (duration) => {
              set((state) => {
                state.playerState.currentDuration = duration
              })
            },
            hasNextSong: () => {
              const { mediaType } = get().playerState
              const { currentList, currentSongIndex, radioList, podcastList } =
                get().songlist

              const nextIndex = currentSongIndex + 1

              if (mediaType === 'song') {
                return nextIndex < currentList.length
              }
              if (mediaType === 'radio') {
                return nextIndex < radioList.length
              }
              if (mediaType === 'podcast') {
                return nextIndex < podcastList.length
              }

              return false
            },
            hasPrevSong: () => {
              const { currentSongIndex } = get().songlist
              return currentSongIndex > 0
            },
            isPlayingOneSong: () => {
              const { currentList } = get().songlist
              return currentList.length === 1
            },
            checkActiveSong: (id: string) => {
              const currentSong = get().songlist.currentSong
              if (currentSong) {
                return id === currentSong.id
              } else {
                return false
              }
            },
            checkIsSongStarred: () => {
              const { currentList, currentSongIndex } = get().songlist
              const { mediaType } = get().playerState
              const song = currentList[currentSongIndex]

              if (mediaType === 'song' && song) {
                const isStarred = typeof song.starred === 'string'

                set((state) => {
                  state.playerState.isSongStarred = isStarred
                })
              } else {
                set((state) => {
                  state.playerState.isSongStarred = false
                })
              }
            },
            starSongInQueue: (id, starred) => {
              // A network reply may arrive after a skip, reorder or queue
              // replacement. Apply it only to matching songs in the live lists.
              const stamp = starred ? new Date().toISOString() : undefined
              set((state) => {
                const { currentList, originalList, shuffledList } =
                  state.songlist
                for (const list of [currentList, originalList, shuffledList]) {
                  for (const song of list) {
                    if (song.id === id) song.starred = stamp
                  }
                }
              })
            },
            starCurrentSong: async () => {
              const { currentSong } = get().songlist
              if (!currentSong?.id || get().playerState.mediaType !== 'song')
                return false
              const starred = typeof currentSong.starred === 'string'
              const ok = await subsonic.star.handleStarItem({
                id: currentSong.id,
                starred,
              })
              if (ok) get().actions.starSongInQueue(currentSong.id, !starred)
              return ok
            },
            setPlaybackRate: (value) => {
              set((state) => {
                state.playerState.currentPlaybackRate = value
              })
            },
            setAudioPlayerRef: (audioPlayer) => {
              set(
                produce((state: IPlayerContext) => {
                  state.playerState.audioPlayerRef = audioPlayer
                }),
              )
            },
            removeSongFromQueue: (id) => {
              const {
                currentList,
                originalList,
                shuffledList,
                currentSongIndex,
                originalSongIndex,
              } = get().songlist

              // Get the removed song index to adjust the current one.
              const removedSongIndex = currentList.findIndex(
                (song) => song.id === id,
              )
              const newCurrentList = currentList.filter(
                (song) => song.id !== id,
              )

              // Clear player state if list is empty
              if (newCurrentList.length === 0) {
                get().actions.clearPlayerState()
                return
              }

              // In case of removing current song, resets the progress
              if (removedSongIndex === currentSongIndex) {
                get().actions.resetProgress()
              }

              const newOriginalList = originalList.filter(
                (song) => song.id !== id,
              )
              const newShuffledList = shuffledList.filter(
                (song) => song.id !== id,
              )

              // Update index to fit new current list
              const updatedCurrentIndex = Math.min(
                currentSongIndex -
                  (removedSongIndex < currentSongIndex ? 1 : 0),
                newCurrentList.length - 1,
              )

              // Update original index
              const removedOriginalIndex = originalList.findIndex(
                (song) => song.id === id,
              )
              const updatedOriginalIndex = Math.min(
                originalSongIndex -
                  (removedOriginalIndex < originalSongIndex ? 1 : 0),
                newOriginalList.length - 1,
              )

              set((state) => {
                state.songlist.currentList = newCurrentList
                state.songlist.originalList = newOriginalList
                state.songlist.shuffledList = newShuffledList
                state.songlist.currentSongIndex = updatedCurrentIndex
                state.songlist.originalSongIndex = updatedOriginalIndex
              })
            },
            removeQueueEntry: (queueKey) => {
              const result = removeEntry(get().songlist, queueKey)
              if (!result) return null
              const { lists, wasCurrent, wasLast, removed } = result
              if (!lists.currentList.length) {
                get().actions.clearPlayerState()
                return removed
              }
              if (wasCurrent) {
                get().actions.resetProgress()
                get().actions.resetAccumulatedTime()
                get().actions.setHasSyncedTheCurrentTrack(false)
                get().actions.setHasScrobbledTheCurrentTrack(false)
              }
              set((state) => {
                Object.assign(state.songlist, {
                  currentList: lists.currentList,
                  originalList: lists.originalList,
                  shuffledList: lists.shuffledList,
                  currentSongIndex: lists.currentSongIndex,
                  originalSongIndex: lists.originalSongIndex,
                })
                // The last song was playing: nothing follows it, so the one
                // before it is selected but doesn't start by itself.
                if (wasCurrent && wasLast) state.playerState.isPlaying = false
              })
              return removed
            },
            restoreQueueEntry: (removed) => {
              const { mediaType } = get().playerState
              if (mediaType !== 'song') return false
              const lists = restoreEntry(get().songlist, removed)
              if (!lists) return false
              // Only the lists and the index of the entry that plays: its
              // position and whether it is paused stay as they are. A queue
              // that was empty comes back paused (clearPlayerState).
              set((state) => {
                Object.assign(state.songlist, {
                  currentList: lists.currentList,
                  originalList: lists.originalList,
                  shuffledList: lists.shuffledList,
                  currentSongIndex: lists.currentSongIndex,
                  originalSongIndex: lists.originalSongIndex,
                })
              })
              return true
            },
            setMainDrawerState: (status) => {
              set((state) => {
                state.playerState.mainDrawerState = status
              })
            },
            setQueueState: (status) => {
              set((state) => {
                state.playerState.queueState = status
              })
            },
            // Every way into and out of the right-hand panel goes through here
            // (0.7.5). The three flags used to be toggled one by one, and two
            // clicks in one moment could leave the panel's flag on with
            // neither tab: a closed panel whose button had to be pressed twice.
            showPanel: (tab) => {
              set((state) => {
                state.playerState.mainDrawerState = tab !== null
                state.playerState.queueState = tab === 'queue'
                state.playerState.lyricsState = tab === 'lyrics'
              })
            },
            toggleQueueAction: () => {
              const { mainDrawerState, queueState } = get().playerState
              get().actions.showPanel(
                mainDrawerState && queueState ? null : 'queue',
              )
            },
            setLyricsState: (status) => {
              set((state) => {
                state.playerState.lyricsState = status
              })
            },
            toggleLyricsAction: () => {
              const { mainDrawerState, lyricsState } = get().playerState
              get().actions.showPanel(
                mainDrawerState && lyricsState ? null : 'lyrics',
              )
            },
            closeDrawer: () => get().actions.showPanel(null),
            setHasSyncedTheCurrentTrack: (value) => {
              set((state) => {
                state.playerState.hasSyncedTheCurrentTrack = value
              })
            },
            setHasScrobbledTheCurrentTrack: (value) => {
              set((state) => {
                state.playerState.hasScrobbledTheCurrentTrack = value
              })
            },
            incrementAccumulatedTime: (delta) => {
              set((state) => {
                state.listenTime.accumulated += delta
              })
            },
            resetAccumulatedTime: () => {
              set((state) => {
                state.listenTime.accumulated = 0
              })
            },
            playFirstSongInQueue: () => {
              set((state) => {
                state.songlist.currentSongIndex = 0
              })
            },
            handleSongEnded: () => {
              const { loopState } = get().playerState
              const {
                hasNextSong,
                playNextSong,
                setPlayingState,
                clearPlayerState,
              } = get().actions

              if (
                get().playerState.mediaType === 'song' &&
                useSleepTimer.getState().until === 'track'
              ) {
                // Sleep timer "end of song": this song is over. The next one
                // is selected but doesn't start (not even for a moment).
                useSleepTimer.getState().set(null)
                if (hasNextSong() || loopState === LoopState.All) {
                  setPlayingState(false)
                  playNextSong()
                } else {
                  get().actions.stopAtEnd()
                }
              } else if (hasNextSong() || loopState === LoopState.All) {
                playNextSong()
                setPlayingState(true)
              } else if (get().playerState.mediaType === 'song') {
                // The queue stays: stopped on its last song, at the start.
                get().actions.stopAtEnd()
              } else {
                clearPlayerState()
                setPlayingState(false)
              }
            },
            getCurrentProgress: () => {
              return get().playerProgress.progress
            },
            updateQueueChecks: () => {
              const { hasPrevSong, hasNextSong } = get().actions

              set((state) => {
                state.playerState.hasPrev = hasPrevSong()
                state.playerState.hasNext = hasNextSong()
              })
            },
            resetConfig: () => {
              set((state) => {
                state.settings.colors.queue.useSongColor = false
                state.settings.colors.bigPlayer.useSongColor = false
                state.settings.colors.bigPlayer.blur.value = 40
                state.settings.colors.bigPlayer.blur.settings = blurSettings
                state.settings.colors.currentSongColorIntensity = 0.65
                state.settings.fullscreen.autoFullscreenEnabled = false
                state.settings.lyrics.preferSyncedLyrics = false
                state.settings.replayGain.values = {
                  enabled: false,
                  type: 'track',
                  preAmp: 0,
                  error: false,
                  defaultGain: -6,
                }
              })
            },
            setCurrentSongColor: (value) => {
              set((state) => {
                state.settings.colors.currentSongColor = value
              })
            },
            setCurrentSongIntensity: (value) => {
              set((state) => {
                state.settings.colors.currentSongColorIntensity = value
              })
            },
            setUseSongColorOnQueue: (value) => {
              set((state) => {
                state.settings.colors.queue.useSongColor = value
              })
            },
            setUseSongColorOnBigPlayer: (value) => {
              set((state) => {
                state.settings.colors.bigPlayer.useSongColor = value
              })
            },
            setBigPlayerBlurValue: (value) => {
              set((state) => {
                state.settings.colors.bigPlayer.blur.value = value
              })
            },
          },
        })),
        { name: 'player_store' },
      ),
      {
        name: 'player_store',
        storage: playerStorage,
        version: 2,
        migrate: (persisted, version) => {
          const state = persisted as {
            settings?: {
              lyrics?: { preferSyncedLyrics?: boolean }
              privacy?: { lrclib?: { enabled?: boolean } }
            }
          }
          if (version < 2 && state?.settings) {
            if (state.settings.lyrics)
              state.settings.lyrics.preferSyncedLyrics = true
            if (state.settings.privacy?.lrclib)
              state.settings.privacy.lrclib.enabled = false
          }
          return state as never
        },
        merge: (persistedState, currentState) => {
          let merged = merge(currentState, persistedState)
          // Always start in the normal window, even with older saved state.
          merged.fullscreen.isFullscreen = false
          // Resumed track: announce it to the server again ("now playing").
          merged.playerState.hasSyncedTheCurrentTrack = false
          // The no-CORS fallback (EQ/visualizer off) is per session only.
          merged.settings.replayGain.values.error = isAudioGraphFallbackActive()
          // Progress is kept under its own key since 0.7.1 (0.7.0 kept it in
          // this store, which then comes in through the merge above).
          const saved = readSavedProgress()
          if (saved) {
            merged.playerProgress.progress = saved.progress
            merged.listenTime.accumulated = saved.accumulated
          }
          resumeForOlder = {
            progress: merged.playerProgress.progress,
            accumulated: merged.listenTime.accumulated,
          }

          idbStorage.getItem<ISongList>(miniStores.songlist, (value) => {
            if (!value) return

            const newState = {
              songlist: keyedSongList(value),
            }

            merged = merge(merged, newState)
          })

          return merged
        },
        partialize: playerSnapshot,
      },
    ),
  ),
  shallow,
)

// ---------------------------------------------------------------- progress
// Where the song was (and how long it has been listened to), for resuming
// after a restart (0.7.1). Saved every 4 s while playing (the store keeps
// whole seconds, so a killed app resumes less than 5 s back), and at once on
// pause, a seek, a song change and when the app closes.
let progressSavedAt = 0
let progressTimer = 0

export function saveProgressNow() {
  window.clearTimeout(progressTimer)
  progressTimer = 0
  progressSavedAt = Date.now()
  const s = usePlayerStore.getState()
  const text = JSON.stringify({
    progress: s.playerProgress.progress,
    accumulated: s.listenTime.accumulated,
    savedAt: Date.now(),
  })
  // The desktop app's file survives the app being killed (localStorage
  // reaches the disk only every few seconds).
  window.api?.progress?.save(text)
  try {
    localStorage.setItem(PROGRESS_KEY, text)
  } catch {
    /* storage full or unavailable: the next save tries again */
  }
}

usePlayerStore.subscribe((state, prev) => {
  const p = state.playerProgress.progress
  const pp = prev.playerProgress.progress
  const songChanged =
    state.songlist.currentSong?.id !== prev.songlist.currentSong?.id
  const playChanged = state.playerState.isPlaying !== prev.playerState.isPlaying
  const accChanged =
    state.listenTime.accumulated !== prev.listenTime.accumulated
  if (p === pp && !songChanged && !playChanged && !accChanged) return
  // A seek: more than a normal second's step.
  if (songChanged || playChanged || Math.abs(p - pp) > 2) {
    saveProgressNow()
    // Written with this same change (persist saves the store right after
    // its subscribers run).
    resumeForOlder = { progress: p, accumulated: state.listenTime.accumulated }
    return
  }
  const wait = PROGRESS_SAVE_MS - (Date.now() - progressSavedAt)
  if (wait <= 0) saveProgressNow()
  else if (!progressTimer)
    progressTimer = window.setTimeout(saveProgressNow, wait)
})

/** On the way out: the position under its own key and in the store. */
export function saveProgressOnClose() {
  saveProgressNow()
  const s = usePlayerStore.getState()
  resumeForOlder = {
    progress: s.playerProgress.progress,
    accumulated: s.listenTime.accumulated,
  }
  // Written straight through persist's own storage: a store change here
  // would wake every subscriber (the playback reporter among them) while
  // the app quits.
  const o = usePlayerStore.persist.getOptions()
  if (!o.storage || !o.partialize || !o.name) return
  try {
    o.storage.setItem(o.name, {
      state: o.partialize(s),
      version: o.version,
    })
  } catch {
    /* storage full or unavailable */
  }
}

window.addEventListener('pagehide', saveProgressOnClose)

usePlayerStore.subscribe(
  (state) => [state.songlist],
  ([songlist]) => {
    idbStorage.setItem(miniStores.songlist, songlist)
  },
  {
    equalityFn: shallow,
  },
)

usePlayerStore.subscribe(
  (state) => [state.songlist.currentList, state.songlist.currentSongIndex],
  () => {
    const playerStore = usePlayerStore.getState()
    const { mediaType } = playerStore.playerState
    if (mediaType === 'radio' || mediaType === 'podcast') return

    playerStore.actions.checkIsSongStarred()
    playerStore.actions.setCurrentSong()

    const { currentList } = playerStore.songlist
    const { progress } = playerStore.playerProgress

    const isSonglistEmpty = currentList.length === 0

    if (isSonglistEmpty) {
      playerStore.fullscreen.reset()
    }

    if (isSonglistEmpty && progress > 0) {
      playerStore.actions.resetProgress()
    }
  },
  {
    equalityFn: shallow,
  },
)

usePlayerStore.subscribe(
  ({ songlist }) => [
    songlist.currentList,
    songlist.radioList,
    songlist.podcastList,
    songlist.currentSongIndex,
  ],
  () => {
    usePlayerStore.getState().actions.updateQueueChecks()
  },
  {
    equalityFn: shallow,
  },
)

usePlayerStore.subscribe(
  (state) => [
    state.songlist.currentSong,
    state.playerState.isPlaying,
    state.playerState.currentDuration,
  ],
  () => {
    discordRpc.sendCurrentSong()
  },
  {
    equalityFn: shallow,
  },
)

usePlayerStore.subscribe(
  (state) => state.playerProgress.progress,
  (progress, prevProgress) => {
    if (Math.abs(progress - prevProgress) > 0.02) {
      discordRpc.sendCurrentSong()
    }
  },
)

usePlayerStore.subscribe((state, prevState) => {
  const currentSong = state.songlist.currentSong ?? null

  if (!currentSong) return

  const progress = state.playerProgress.progress
  const prevProgress = prevState.playerProgress.progress
  const duration = currentSong.duration
  const isPlaying = state.playerState.isPlaying

  const hasSynced = state.playerState.hasSyncedTheCurrentTrack

  if (progress >= 1 && prevProgress < 1 && !hasSynced) {
    usePlayerStore.getState().actions.setHasSyncedTheCurrentTrack(true)

    scrobble.send(currentSong, false)
  }

  const timeDelta = progress - prevProgress

  // Looping the same track (repeat one) jumps back to the start without a
  // song change: treat it as a new listen.
  if (
    prevProgress > 5 &&
    progress <= 1 &&
    duration > 0 &&
    prevProgress >= duration - 3 &&
    state.playerState.loopState === LoopState.One
  ) {
    const { actions } = usePlayerStore.getState()
    actions.resetAccumulatedTime()
    actions.setHasScrobbledTheCurrentTrack(false)
    actions.setHasSyncedTheCurrentTrack(false)
  }

  if (isPlaying && timeDelta > 0 && timeDelta <= 2) {
    usePlayerStore.getState().actions.incrementAccumulatedTime(timeDelta)
  }

  const accumulatedTime = usePlayerStore.getState().listenTime.accumulated

  const halfDuration = duration / 2
  const fourMinutesInSeconds = 60 * 4
  const targetTime = Math.min(halfDuration, fourMinutesInSeconds)

  const hasScrobbled =
    usePlayerStore.getState().playerState.hasScrobbledTheCurrentTrack

  if (duration > 0 && accumulatedTime >= targetTime && !hasScrobbled) {
    usePlayerStore.getState().actions.setHasScrobbledTheCurrentTrack(true)

    scrobble.send(currentSong, true)
  }
})

function desktopStateListener() {
  if (!isDesktop()) return

  const { togglePlayPause, playPrevSong, playNextSong } =
    usePlayerStore.getState().actions

  window.api.playerStateListener((action) => {
    if (action === 'togglePlayPause') togglePlayPause()
    if (action === 'skipBackwards') playPrevSong()
    if (action === 'skipForward') playNextSong()
  })
}

desktopStateListener()

function updateDesktopState() {
  if (!isDesktop()) return

  const { isPlaying, hasPrev, hasNext } = usePlayerStore.getState().playerState
  const { currentList, podcastList, radioList } =
    usePlayerStore.getState().songlist

  const hasSongs = currentList.length >= 1
  const hasPodcasts = podcastList.length >= 1
  const hasRadios = radioList.length >= 1

  window.api.updatePlayerState({
    isPlaying,
    hasPrevious: hasPrev,
    hasNext,
    hasSonglist: hasSongs || hasPodcasts || hasRadios,
  })
}

updateDesktopState()

// 0.7.4: the four flags the tray and taskbar buttons show, not the list
// itself. A reorder or shuffle (a new list with the same songs) no longer
// sends the same flags again, and a podcast or radio list alone now
// updates them too (they were not watched).
usePlayerStore.subscribe(
  (state) => [
    state.playerState.isPlaying,
    state.playerState.hasPrev,
    state.playerState.hasNext,
    state.songlist.currentList.length >= 1 ||
      state.songlist.podcastList.length >= 1 ||
      state.songlist.radioList.length >= 1,
  ],
  () => {
    updateDesktopState()
  },
  {
    equalityFn: shallow,
  },
)

export const usePlayerActions = () => usePlayerStore((state) => state.actions)

export const usePlayerSonglist = () =>
  usePlayerStore((state) => {
    const {
      currentList,
      currentSong,
      currentSongIndex,
      podcastList,
      radioList,
    } = state.songlist

    return {
      currentList,
      currentSong,
      currentSongIndex,
      podcastList,
      radioList,
    }
  })

export const usePlayerCurrentSong = () =>
  usePlayerStore((state) => state.songlist.currentSong)

/** Whether `id` is the current song: a boolean per row (0.7.4). */
export const useIsCurrentSongId = (id: string | undefined) =>
  usePlayerStore(
    (state) => id !== undefined && state.songlist.currentSong.id === id,
  )

export const usePlayerCurrentSongIndex = () =>
  usePlayerStore((state) => state.songlist.currentSongIndex)

export const usePlayerProgress = () =>
  usePlayerStore((state) => state.playerProgress.progress)

export const usePlayerVolume = () => ({
  volume: usePlayerStore((state) => state.playerState.volume),
  setVolume: usePlayerStore((state) => state.actions.setVolume),
  handleVolumeWheel: usePlayerStore((state) => state.actions.handleVolumeWheel),
})

export const useVolumeSettings = () =>
  usePlayerStore((state) => state.settings.volume)

export const useReplayGainState = () => {
  const { enabled, type, preAmp, error, defaultGain } = usePlayerStore(
    (state) => state.settings.replayGain.values,
  )

  return {
    replayGainEnabled: enabled,
    replayGainType: type,
    replayGainPreAmp: preAmp,
    replayGainError: error,
    replayGainDefaultGain: defaultGain,
  }
}

export const useReplayGainActions = () =>
  usePlayerStore((state) => state.settings.replayGain.actions)

export const useFullscreenPlayerSettings = () =>
  usePlayerStore((state) => state.settings.fullscreen)

export const useLrcLibSettings = () =>
  usePlayerStore((state) => state.settings.privacy.lrclib)

export const useLyricsSettings = () =>
  usePlayerStore((state) => state.settings.lyrics)

export const usePlayerSettings = () => usePlayerStore((state) => state.settings)

export const usePlayerMediaType = () => {
  const mediaType = usePlayerStore((state) => state.playerState.mediaType)
  const isSong = mediaType === 'song'
  const isRadio = mediaType === 'radio'
  const isPodcast = mediaType === 'podcast'

  return {
    isSong,
    isRadio,
    isPodcast,
  }
}

export const usePlayerIsPlaying = () =>
  usePlayerStore((state) => state.playerState.isPlaying)

export const usePlayerDuration = () =>
  usePlayerStore((state) => state.playerState.currentDuration)

export const usePlayerSongStarred = () =>
  usePlayerStore((state) => state.playerState.isSongStarred)

export const usePlayerShuffle = () =>
  usePlayerStore((state) => state.playerState.isShuffleActive)

export const usePlayerLoop = () =>
  usePlayerStore((state) => state.playerState.loopState)

export const usePlayerPrevAndNext = () =>
  usePlayerStore((state) => ({
    hasPrev: state.playerState.hasPrev,
    hasNext: state.playerState.hasNext,
  }))

export const usePlayerRef = () =>
  usePlayerStore((state) => state.playerState.audioPlayerRef)

export const getVolume = () => usePlayerStore.getState().playerState.volume

export const useMainDrawerState = () =>
  usePlayerStore((state) => ({
    mainDrawerState: state.playerState.mainDrawerState,
    setMainDrawerState: state.actions.setMainDrawerState,
    showPanel: state.actions.showPanel,
    closeDrawer: state.actions.closeDrawer,
  }))

export const useQueueState = () =>
  usePlayerStore((state) => ({
    queueState: state.playerState.queueState,
    toggleQueueAction: state.actions.toggleQueueAction,
  }))

export const useLyricsState = () =>
  usePlayerStore((state) => ({
    lyricsState: state.playerState.lyricsState,
    toggleLyricsAction: state.actions.toggleLyricsAction,
  }))

export const useSongColor = () =>
  usePlayerStore((state) => {
    const { currentSongColor, currentSongColorIntensity, queue } =
      state.settings.colors
    const { useSongColor, blur } = state.settings.colors.bigPlayer
    const {
      setCurrentSongColor,
      setUseSongColorOnQueue,
      setUseSongColorOnBigPlayer,
      setBigPlayerBlurValue,
      setCurrentSongIntensity,
    } = state.actions

    return {
      currentSongColor,
      setCurrentSongColor,
      currentSongColorIntensity,
      setCurrentSongIntensity,
      useSongColorOnQueue: queue.useSongColor,
      useSongColorOnBigPlayer: useSongColor,
      setUseSongColorOnQueue,
      setUseSongColorOnBigPlayer,
      bigPlayerBlur: blur,
      setBigPlayerBlurValue,
    }
  })

export const usePlayerCurrentList = () =>
  usePlayerStore((state) => state.songlist.currentList)

export const usePlayerFullscreen = () =>
  usePlayerStore((state) => state.fullscreen)

export const usePlayerContext = () =>
  usePlayerStore((state) => state.playerState.playbackContext)

// 0.7.4: one selector that answers for this card only. Before, every
// album, artist and playlist card on the page subscribed to the global
// playing flag and re-rendered on each play/pause, even the inactive ones.
const useContextVerification = (id: string, type: PlaybackSourceType) =>
  usePlayerStore((state) => {
    const { source } = state.playerState.playbackContext
    const isActive = Boolean(source && source.type === type && source.id === id)
    return { isActive, isPlaying: isActive && state.playerState.isPlaying }
  })

export const useIsPlaylistPlaying = (playlistId: string) => {
  const { isActive, isPlaying } = useContextVerification(playlistId, 'playlist')

  return {
    isPlaylistActive: isActive,
    isPlaylistPlaying: isPlaying,
  }
}

export const useIsAlbumPlaying = (albumId: string) => {
  const { isActive, isPlaying } = useContextVerification(albumId, 'album')

  return {
    isAlbumActive: isActive,
    isAlbumPlaying: isPlaying,
  }
}

export const useIsArtistPlaying = (artistId: string) => {
  const { isActive, isPlaying } = useContextVerification(artistId, 'artist')

  return {
    isArtistActive: isActive,
    isArtistPlaying: isPlaying,
  }
}

export const useIsSingleSongPlaying = (songId: string) => {
  const playingSongId = usePlayerStore((state) => state.songlist.currentSong.id)
  const { source } = usePlayerStore(
    (store) => store.playerState.playbackContext,
  )
  const isPlayerPlaying = usePlayerStore((state) => state.playerState.isPlaying)

  if (source) return { isSongPlaying: false }

  const isSongActive = playingSongId === songId
  const isSongPlaying = isSongActive && isPlayerPlaying

  return {
    isSongActive,
    isSongPlaying,
  }
}
