import { subscribeWithSelector } from 'zustand/middleware'
import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'
import * as commands from '@/playback/commands'
import {
  onPlayback,
  type PlaybackState,
  type QueueState,
  usePlaybackStore,
  usePositionStore,
  useQueueStore,
} from '@/playback/stores'
import {
  type IPlayerActions,
  type IPlayerContext,
  LoopState,
  type PlaybackSourceType,
} from '@/types/playerContext'
import {
  type PanelsState,
  setFullscreen,
  showPanel,
  toggleLyricsPanel,
  toggleQueuePanel,
  usePanelsStore,
} from './panels.store'
import {
  resetPlayerSettings,
  setSongColors,
  usePlayerSettingsStore,
} from './player-settings.store'

/**
 * The player as the screens see it (0.8.0): the names of 0.7.5 on top of the
 * small stores that now hold it (playback/stores.ts, panels.store.ts,
 * player-settings.store.ts). The hooks below follow only what they show.
 * usePlayerStore itself is everything in one piece, for code that needs the
 * queue, the position and the playing state of the same moment.
 */

const actions: IPlayerActions = {
  playSong: commands.playSong,
  setSongList: commands.setSongList,
  starSongInQueue: commands.starSongInQueue,
  starCurrentSong: commands.starCurrentSong,
  setPlayingState: commands.setPlayingState,
  setPlaybackError: commands.setPlaybackError,
  stopAtEnd: commands.stopAtEnd,
  togglePlayPause: commands.togglePlayPause,
  toggleLoop: commands.toggleLoop,
  toggleShuffle: commands.toggleShuffle,
  checkActiveSong: commands.checkActiveSong,
  playNextSong: commands.playNextSong,
  playPrevSong: commands.playPrevSong,
  hasNextSong: commands.hasNextSong,
  hasPrevSong: commands.hasPrevSong,
  isPlayingOneSong: commands.isPlayingOneSong,
  clearPlayerState: commands.clearPlayerState,
  clearQueue: commands.clearQueue,
  setSongRatingInQueue: commands.setSongRatingInQueue,
  setProgress: commands.setProgress,
  setVolume: commands.setVolume,
  handleVolumeWheel: commands.handleVolumeWheel,
  setNextOnQueue: commands.setNextOnQueue,
  setLastOnQueue: commands.setLastOnQueue,
  replaceQueueOrder: commands.replaceQueueOrder,
  moveInQueue: commands.moveInQueue,
  removeSongFromQueue: commands.removeSongFromQueue,
  removeQueueEntry: commands.removeQueueEntry,
  restoreQueueEntry: commands.restoreQueueEntry,
  handleSongEnded: commands.handleSongEnded,
  getCurrentProgress: commands.getCurrentProgress,
  setMainDrawerState: (mainDrawerState) =>
    usePanelsStore.setState({ mainDrawerState }),
  setQueueState: (queueState) => usePanelsStore.setState({ queueState }),
  setLyricsState: (lyricsState) => usePanelsStore.setState({ lyricsState }),
  toggleQueueAction: toggleQueuePanel,
  toggleLyricsAction: toggleLyricsPanel,
  showPanel,
  closeDrawer: () => showPanel(null),
  resetConfig: resetPlayerSettings,
  setCurrentSongColor: (value) =>
    setSongColors((colors) => {
      colors.currentSongColor = value
    }),
  setCurrentSongIntensity: (value) =>
    setSongColors((colors) => {
      colors.currentSongColorIntensity = value
    }),
  setUseSongColorOnQueue: (value) =>
    setSongColors((colors) => {
      colors.queue.useSongColor = value
    }),
  setUseSongColorOnBigPlayer: (value) =>
    setSongColors((colors) => {
      colors.bigPlayer.useSongColor = value
    }),
  setBigPlayerBlurValue: (value) =>
    setSongColors((colors) => {
      colors.bigPlayer.blur.value = value
    }),
}

const isStarred = (q: QueueState) => typeof q.currentSong.starred === 'string'
const hasPrev = (q: QueueState) => q.currentSongIndex > 0
const hasNext = (q: QueueState) => q.currentSongIndex + 1 < q.currentList.length

// ---------------------------------------------------------------- one piece

const songlistOf = (q: QueueState): IPlayerContext['songlist'] => ({
  shuffledList: q.shuffledList,
  currentList: q.currentList,
  currentSongIndex: q.currentSongIndex,
  currentSong: q.currentSong,
  originalList: q.originalList,
  originalSongIndex: q.originalSongIndex,
})

const playerStateOf = (
  q: QueueState,
  p: PlaybackState,
  panels: PanelsState,
): IPlayerContext['playerState'] => ({
  isPlaying: p.isPlaying,
  loopState: p.loopState,
  isShuffleActive: q.isShuffleActive,
  isSongStarred: isStarred(q),
  volume: p.volume,
  currentDuration: p.duration,
  audioPlayerRef: p.element,
  mainDrawerState: panels.mainDrawerState,
  queueState: panels.queueState,
  lyricsState: panels.lyricsState,
  hasSyncedTheCurrentTrack: p.announced,
  hasScrobbledTheCurrentTrack: p.listened,
  hasPrev: hasPrev(q),
  hasNext: hasNext(q),
  playbackContext: { isSourceModified: false, source: q.source },
  playbackError: p.error,
})

const fullscreenOf = (panels: PanelsState): IPlayerContext['fullscreen'] => ({
  isFullscreen: panels.isFullscreen,
  setIsFullscreen: setFullscreen,
  reset: () => setFullscreen(false),
})

/** The parts whose store changed; the others stay the same objects. */
function sync() {
  const q = useQueueStore.getState()
  const p = usePlaybackStore.getState()
  const position = usePositionStore.getState()
  const panels = usePanelsStore.getState()
  const next: Partial<IPlayerContext> = {}
  if (q !== seen.q) next.songlist = songlistOf(q)
  if (q !== seen.q || p !== seen.p || panels !== seen.panels)
    next.playerState = playerStateOf(q, p, panels)
  if (panels !== seen.panels) next.fullscreen = fullscreenOf(panels)
  if (position !== seen.position) {
    next.playerProgress = { progress: position.progress }
    next.listenTime = { accumulated: position.accumulated }
  }
  seen = { q, p, position, panels }
  if (Object.keys(next).length) usePlayerStore.setState(next)
}

let seen = {
  q: useQueueStore.getState(),
  p: usePlaybackStore.getState(),
  position: usePositionStore.getState(),
  panels: usePanelsStore.getState(),
}

export const usePlayerStore = createWithEqualityFn<IPlayerContext>()(
  subscribeWithSelector(() => ({
    songlist: songlistOf(seen.q),
    playerState: playerStateOf(seen.q, seen.p, seen.panels),
    fullscreen: fullscreenOf(seen.panels),
    playerProgress: { progress: seen.position.progress },
    listenTime: { accumulated: seen.position.accumulated },
    settings: usePlayerSettingsStore.getState(),
    actions,
  })),
  shallow,
)

onPlayback(sync)
usePanelsStore.subscribe(sync)
usePlayerSettingsStore.subscribe((settings) =>
  usePlayerStore.setState({ settings }),
)

// ---------------------------------------------------------------- hooks

export const usePlayerActions = () => actions

export const usePlayerSonglist = () =>
  useQueueStore(({ currentList, currentSong, currentSongIndex }) => ({
    currentList,
    currentSong,
    currentSongIndex,
  }))

export const usePlayerCurrentSong = () => useQueueStore((q) => q.currentSong)

export const usePlayerCurrentSongIndex = () =>
  useQueueStore((q) => q.currentSongIndex)

export const usePlayerProgress = () => usePositionStore((s) => s.progress)

export const usePlayerVolume = () => ({
  volume: usePlaybackStore((p) => p.volume),
  setVolume: commands.setVolume,
  handleVolumeWheel: commands.handleVolumeWheel,
})

export const useVolumeSettings = () => usePlayerSettingsStore((s) => s.volume)

export const useReplayGainState = () => {
  const { enabled, type, preAmp, error, defaultGain } = usePlayerSettingsStore(
    (s) => s.replayGain.values,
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
  usePlayerSettingsStore((s) => s.replayGain.actions)

export const useFullscreenPlayerSettings = () =>
  usePlayerSettingsStore((s) => s.fullscreen)

export const useLrcLibSettings = () =>
  usePlayerSettingsStore((s) => s.privacy.lrclib)

export const useLyricsSettings = () => usePlayerSettingsStore((s) => s.lyrics)

export const usePlayerSettings = () => usePlayerSettingsStore((s) => s)

export const usePlayerIsPlaying = () => usePlaybackStore((p) => p.isPlaying)

export const usePlayerDuration = () => usePlaybackStore((p) => p.duration)

export const usePlayerSongStarred = () => useQueueStore(isStarred)

export const usePlayerShuffle = () => useQueueStore((q) => q.isShuffleActive)

export const usePlayerLoop = () => usePlaybackStore((p) => p.loopState)

export const usePlayerPrevAndNext = () =>
  useQueueStore((q) => ({ hasPrev: hasPrev(q), hasNext: hasNext(q) }))

export const usePlayerRef = () => usePlaybackStore((p) => p.element)

export const useMainDrawerState = () => ({
  mainDrawerState: usePanelsStore((s) => s.mainDrawerState),
  setMainDrawerState: actions.setMainDrawerState,
  showPanel,
  closeDrawer: actions.closeDrawer,
})

export const useQueueState = () => ({
  queueState: usePanelsStore((s) => s.queueState),
  toggleQueueAction: toggleQueuePanel,
})

export const useLyricsState = () => ({
  lyricsState: usePanelsStore((s) => s.lyricsState),
  toggleLyricsAction: toggleLyricsPanel,
})

export const useSongColor = () => {
  const { currentSongColor, currentSongColorIntensity, queue, bigPlayer } =
    usePlayerSettingsStore((s) => s.colors)

  return {
    currentSongColor,
    setCurrentSongColor: actions.setCurrentSongColor,
    currentSongColorIntensity,
    setCurrentSongIntensity: actions.setCurrentSongIntensity,
    useSongColorOnQueue: queue.useSongColor,
    useSongColorOnBigPlayer: bigPlayer.useSongColor,
    setUseSongColorOnQueue: actions.setUseSongColorOnQueue,
    setUseSongColorOnBigPlayer: actions.setUseSongColorOnBigPlayer,
    bigPlayerBlur: bigPlayer.blur,
    setBigPlayerBlurValue: actions.setBigPlayerBlurValue,
  }
}

export const usePlayerCurrentList = () => useQueueStore((q) => q.currentList)

const { setIsFullscreen, reset } = fullscreenOf(usePanelsStore.getState())
export const usePlayerFullscreen = () => ({
  isFullscreen: usePanelsStore((s) => s.isFullscreen),
  setIsFullscreen,
  reset,
})

// 0.7.4: one answer for this card only, so the other cards on the page don't
// wake up for it.
const useContextVerification = (id: string, type: PlaybackSourceType) => {
  const isActive = useQueueStore(({ source }) =>
    Boolean(source && source.type === type && source.id === id),
  )
  const isPlaying = usePlaybackStore((p) => isActive && p.isPlaying)
  return { isActive, isPlaying }
}

/** The record of a table that is in the player: the song, or where it is from. */
export const useActiveRecordId = (kind: string) =>
  useQueueStore((q) =>
    kind === 'song'
      ? q.currentSong.id
      : q.source?.type === kind
        ? q.source.id
        : undefined,
  )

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
  const isSongActive = useQueueStore(
    (q) => !q.source && q.currentSong.id === songId,
  )
  const isSongPlaying = usePlaybackStore((p) => isSongActive && p.isPlaying)

  return {
    isSongActive,
    isSongPlaying,
  }
}

export { LoopState }
