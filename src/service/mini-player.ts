import { create } from 'zustand'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { isSyncedLrc, parseLrc } from '@/app/components/fullscreen/lrc'
import { queryClient } from '@/lib/queryClient'
import {
  handleVolumeWheel,
  hasNextSong,
  hasPrevSong,
  isPlayingOneSong,
  playNextSong,
  playPrevSong,
  setProgress,
  setSongList,
  starCurrentSong,
  toggleLoop,
  togglePlayPause,
  toggleShuffle,
} from '@/playback/commands'
import { usePlaybackStore, useQueueStore } from '@/playback/stores'
import { lyricsQuery } from '@/service/lyrics-query'
import { comingUp } from '@/service/mini-rules'
import { jumpClock, playbackClock } from '@/service/playback-clock'
import { useAppStore } from '@/store/app.store'
import {
  useBitPerfect,
  useMpvRuntime,
  volumeIsFixed,
} from '@/store/bitperfect.store'
import { useEffectsStore } from '@/store/effects.store'
import {
  miniSettings,
  setMiniSettings,
  useRimelightSettings,
} from '@/store/rimelight-settings.store'
import { useThemeStore } from '@/store/theme.store'
import { LoopState } from '@/types/playerContext'
import type { ILyric, ISong } from '@/types/responses/song'
import { COVER_SIZE } from '@/utils/cover-size'
import type {
  MiniClock,
  MiniCommand,
  MiniPictureSources,
  MiniState,
} from '../../electron/preload/mini-types'

/**
 * The main window's side of the mini player (0.8.1). While it is open, this
 * tells it everything it shows, once for each change and never on a timer: the
 * small window moves its time line and its lyrics by itself, from "position X
 * at time T". What somebody does there comes back as a command and goes the
 * same way as the tray's and the media keys'. While it is closed, nothing
 * here listens to anything.
 */

/** The same moment on the computer's clock, which both windows share. Worked
 * out once for each change: a second time would be a rounding away and look
 * like another change. */
let shared: { seq: number; clock: MiniClock } | null = null
function sharedClock(): MiniClock {
  const { at, from, rate, adjust, adjustMs, seq } = playbackClock.segment()
  if (shared?.seq !== seq)
    shared = {
      seq,
      clock: {
        at: at - performance.now() + Date.now(),
        from,
        rate,
        adjust,
        adjustMs,
      },
    }
  return shared.clock
}

/** Synced lines of the playing song, once they are known. */
let lyrics: { of: string; lines: MiniState['lyrics'] } | null = null

const nameOf = (s: ISong) => `${s.id}\n${s.artist}\n${s.title}\n${s.duration}`

function readLyrics(song: ISong) {
  const query = lyricsQuery(song)
  const use = (found: ILyric | undefined) => {
    const text = found?.value ?? ''
    lyrics = {
      of: nameOf(song),
      // Whole lines: it is too small for words.
      lines: isSyncedLrc(text)
        ? parseLrc(text).map((l) => ({ time: l.time, text: l.text }))
        : null,
    }
  }
  const kept = queryClient.getQueryData<ILyric>(query.queryKey)
  if (kept) use(kept)
  else {
    lyrics = { of: nameOf(song), lines: null }
    queryClient.fetchQuery(query).catch(() => {
      // None for now: the panel and fullscreen say why.
    })
  }
}

function stateNow(): { state: MiniState; pictures: MiniPictureSources } {
  const q = useQueueStore.getState()
  const p = usePlaybackStore.getState()
  const { backdrop } = useRimelightSettings.getState()
  const settings = miniSettings()
  const song = q.currentSong.id ? q.currentSong : null
  const repeatAll = p.loopState === LoopState.All
  const next = settings.nextSongs
    ? comingUp(q.currentList, q.currentSongIndex, repeatAll)
    : []

  if (!song || !settings.lyrics) lyrics = null
  else if (lyrics?.of !== nameOf(song)) readLyrics(song)

  const pictures: MiniPictureSources = {}
  for (const s of [song, ...next.map((n) => n.entry)])
    if (s?.coverArt && !pictures[s.coverArt]) {
      const at = (size: (typeof COVER_SIZE)[keyof typeof COVER_SIZE]) =>
        getSimpleCoverArtUrl(s.coverArt, 'song', size)
      pictures[s.coverArt] = {
        row: at(COVER_SIZE.row),
        header: at(COVER_SIZE.header),
        full: at(COVER_SIZE.full),
      }
    }

  return {
    pictures,
    state: {
      song: song && {
        id: song.id,
        title: song.title,
        artist: song.artist,
        cover: song.coverArt || null,
      },
      playing: p.isPlaying,
      duration: song ? p.duration : 0,
      clock: sharedClock(),
      canSeek: Boolean(song) && Number.isFinite(p.duration) && p.duration > 0,
      liked: useAppStore.getState().pages.hideFavoritesSection
        ? null
        : typeof q.currentSong.starred === 'string',
      shuffle: q.isShuffleActive,
      // As the player bar's button.
      canShuffle: Boolean(song) && !isPlayingOneSong() && hasNextSong(),
      repeat: p.loopState,
      hasPrev: Boolean(song) && hasPrevSong(),
      hasNext: Boolean(song) && (hasNextSong() || repeatAll),
      volume: p.volume,
      volumeFixed: volumeIsFixed(),
      lyrics: lyrics?.lines ?? null,
      next: next.map(({ index, entry }) => ({
        index,
        key: entry.queueKey ?? entry.id,
        title: entry.title,
        artist: entry.artist,
        cover: entry.coverArt || null,
      })),
      look: {
        theme: useThemeStore.getState().theme,
        backdrop,
        reduceEffects: useEffectsStore.getState().reduceEffects,
      },
      settings,
    },
  }
}

function run(command: MiniCommand) {
  const song = useQueueStore.getState().currentSong
  // The setting can be changed without a song.
  if (command.do === 'keepOnTop') {
    setMiniSettings({ keepOnTop: command.on })
    return
  }
  if (!song.id) return
  const { state } = stateNow()
  switch (command.do) {
    case 'playPause':
      togglePlayPause()
      break
    case 'next':
      if (state.hasNext) playNextSong()
      break
    case 'previous':
      if (state.hasPrev) playPrevSong()
      break
    case 'like':
      if (state.liked !== null) starCurrentSong()
      break
    case 'shuffle':
      if (state.canShuffle) toggleShuffle()
      break
    case 'repeat':
      toggleLoop()
      break
    case 'volume':
      if (!state.volumeFixed) handleVolumeWheel(!command.up)
      break
    case 'seek': {
      const { element, duration } = usePlaybackStore.getState()
      if (!state.canSeek || !element) break
      const to = Math.min(command.seconds, duration)
      element.currentTime = to
      setProgress(to)
      // It shows the new place at once (the engine confirms it later).
      jumpClock(to)
      break
    }
    case 'play': {
      // The queue may have changed since the row was drawn.
      const { currentList } = useQueueStore.getState()
      const entry = currentList[command.index]
      if (entry && (entry.queueKey ?? entry.id) === command.key)
        setSongList(currentList, command.index)
      break
    }
  }
}

let stop: (() => void) | null = null

/** Whether it is open, for its button in the player bar. */
export const useMiniOpen = create(() => false)

export const toggleMini = () => window.api?.mini.toggle()

function start() {
  if (stop) return
  let last = ''
  let waiting = false
  const push = () => {
    waiting = false
    if (!stop) return
    const { state, pictures } = stateNow()
    const now = JSON.stringify([state, pictures])
    if (now === last) return
    last = now
    window.api.mini.state(state, pictures)
  }
  // One command can change several stores: told once, when all is in place.
  // A microtask, because timers are held back while this window is minimized.
  const changed = () => {
    if (waiting) return
    waiting = true
    queueMicrotask(push)
  }
  const found = () => {
    const song = useQueueStore.getState().currentSong
    if (!song.id || lyrics?.of !== nameOf(song)) return
    const kept = queryClient.getQueryData<ILyric>(lyricsQuery(song).queryKey)
    if (!kept) return
    const before = lyrics.lines
    readLyrics(song)
    if (JSON.stringify(before) !== JSON.stringify(lyrics.lines)) changed()
  }
  const offs = [
    useQueueStore.subscribe(changed),
    usePlaybackStore.subscribe(changed),
    playbackClock.subscribe(changed),
    useRimelightSettings.subscribe(changed),
    useThemeStore.subscribe(changed),
    useEffectsStore.subscribe(changed),
    useAppStore.subscribe(changed),
    useBitPerfect.subscribe(changed),
    useMpvRuntime.subscribe(changed),
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success') found()
    }),
  ]
  stop = () => {
    for (const off of offs) off()
    stop = null
    lyrics = null
    shared = null
  }
  push()
}

/** Once, when the app starts. */
export function startMiniPlayer() {
  // In a browser (development) there is no second window.
  const mini = window.api?.mini
  if (!mini) return
  mini.onWanted((wanted) => {
    useMiniOpen.setState(wanted, true)
    if (!wanted) stop?.()
    else if (stop) {
      // Asked again: this window is the same, but the other side is new.
      stop()
      start()
    } else start()
  })
  mini.onCommand(run)
}
