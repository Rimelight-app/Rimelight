import merge from 'lodash/merge'
import omit from 'lodash/omit'
import { usePlayerSettingsStore } from '@/store/player-settings.store'
import {
  type IPlayerSettings,
  LoopState,
  type PlaybackSource,
} from '@/types/playerContext'
import { isAudioGraphFallbackActive } from '@/utils/audio-graph-fallback'
import { logger } from '@/utils/logger'
import { EMPTY_QUEUE, entryIndex, type Queue, songAt } from './queue-rules'
import { readSavedQueue, saveQueue } from './queue-saver'
import {
  change,
  queueState,
  together,
  usePlaybackStore,
  usePositionStore,
  useQueueStore,
} from './stores'

/**
 * What of the player is kept for the next start, and where:
 *   player_store     settings, volume, repeat, shuffle, what was played
 *                    (localStorage; the same form as in 0.7.5)
 *   player_progress  the position, every 4 s while playing (localStorage and
 *                    a file of the desktop app)
 *   the queue        its own database (queue-saver.ts)
 */
const STORE_KEY = 'player_store'
const STORE_VERSION = 2
const PROGRESS_KEY = 'player_progress'
const PROGRESS_SAVE_MS = 4000

type SavedProgress = {
  progress: number
  accumulated: number
  savedAt: number
  /** Which entry of the queue it belongs to (0.8.0). */
  entry?: string
}

// ---------------------------------------------------------------- position

function parseProgress(text: string | null | undefined): SavedProgress | null {
  try {
    const v = JSON.parse(text ?? 'null')
    if (v && Number.isFinite(v.progress))
      return {
        progress: Math.max(0, v.progress),
        accumulated: Number.isFinite(v.accumulated) ? v.accumulated : 0,
        savedAt: Number.isFinite(v.savedAt) ? v.savedAt : 0,
        entry: typeof v.entry === 'string' ? v.entry : undefined,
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
    /* an older main process */
  }
  const fromStorage = parseProgress(localStorage.getItem(PROGRESS_KEY))
  if (!fromFile) return fromStorage
  if (!fromStorage) return fromFile
  return fromFile.savedAt >= fromStorage.savedAt ? fromFile : fromStorage
}

let progressSavedAt = 0
let progressTimer = 0
/** The position in player_store, where 0.7.0 and older look for it. */
let resumeForOlder = { progress: 0, accumulated: 0 }

export function saveProgressNow() {
  window.clearTimeout(progressTimer)
  progressTimer = 0
  progressSavedAt = Date.now()
  const { progress, accumulated } = usePositionStore.getState()
  const text = JSON.stringify({
    progress,
    accumulated,
    savedAt: progressSavedAt,
    entry: useQueueStore.getState().currentSong.queueKey,
  } satisfies SavedProgress)
  // The desktop app's file survives the app being killed (localStorage
  // reaches the disk only every few seconds).
  window.api?.progress?.save(text)
  try {
    localStorage.setItem(PROGRESS_KEY, text)
  } catch {
    /* storage full or unavailable: the next save tries again */
  }
}

/** At once on pause, a seek and a song change; else every 4 s. */
function saveProgressSoon(now: boolean) {
  if (now) {
    saveProgressNow()
    return
  }
  const wait = PROGRESS_SAVE_MS - (Date.now() - progressSavedAt)
  if (wait <= 0) saveProgressNow()
  else if (!progressTimer)
    progressTimer = window.setTimeout(saveProgressNow, wait)
}

// ---------------------------------------------------------------- the rest

let written: string | null = null

function saveStore() {
  const q = useQueueStore.getState()
  const p = usePlaybackStore.getState()
  const state = {
    playerState: {
      loopState: p.loopState,
      isShuffleActive: q.isShuffleActive,
      isSongStarred: typeof q.currentSong.starred === 'string',
      volume: p.volume,
      currentDuration: p.duration,
      hasSyncedTheCurrentTrack: p.announced,
      hasScrobbledTheCurrentTrack: p.listened,
      hasPrev: q.currentSongIndex > 0,
      hasNext: q.currentSongIndex + 1 < q.currentList.length,
      playbackContext: { isSourceModified: false, source: q.source },
    },
    fullscreen: {},
    settings: omit(usePlayerSettingsStore.getState(), [
      'colors.bigPlayer.blur.settings',
    ]),
    playerProgress: { progress: resumeForOlder.progress },
    listenTime: { accumulated: resumeForOlder.accumulated },
  }
  const text = JSON.stringify({ state, version: STORE_VERSION })
  if (text === written) return
  try {
    localStorage.setItem(STORE_KEY, text)
    written = text
  } catch {
    /* storage full or unavailable: the next change tries again */
  }
}

let storeTimer = 0
/** After the change is on screen; several changes are one write. */
function saveStoreSoon() {
  if (!storeTimer)
    storeTimer = window.setTimeout(() => {
      storeTimer = 0
      saveStore()
    }, 0)
}

/** On the way out: everything that isn't written yet, at once. */
export function saveProgressOnClose() {
  saveProgressNow()
  const { progress, accumulated } = usePositionStore.getState()
  resumeForOlder = { progress, accumulated }
  window.clearTimeout(storeTimer)
  storeTimer = 0
  saveStore()
}

// ---------------------------------------------------------------- start

type OldState = {
  playerState?: {
    mediaType?: string
    loopState?: LoopState
    isShuffleActive?: boolean
    volume?: number
    currentDuration?: number
    hasScrobbledTheCurrentTrack?: boolean
    playbackContext?: { source?: PlaybackSource | null }
  }
  settings?: Partial<IPlayerSettings>
  playerProgress?: { progress?: number }
  listenTime?: { accumulated?: number }
}

function readStore(): OldState {
  try {
    written = localStorage.getItem(STORE_KEY)
    const saved = JSON.parse(written ?? 'null')
    const state = (saved?.state ?? {}) as OldState
    // Before version 2 synced lyrics were off and LRCLIB on by default.
    if ((saved?.version ?? 0) < 2 && state.settings) {
      if (state.settings.lyrics) state.settings.lyrics.preferSyncedLyrics = true
      if (state.settings.privacy?.lrclib)
        state.settings.privacy.lrclib.enabled = false
    }
    return state
  } catch (error) {
    logger.error('[player] the saved player could not be read', error)
    return {}
  }
}

/** Puts the saved player back. Everything but the queue is there at once. */
function restoreStore() {
  const old = readStore()
  const player = old.playerState ?? {}
  // Closed while a podcast or a station was playing (up to 0.7.5): there are
  // no songs in the queue, and its position means nothing here.
  const wasSong = (player.mediaType ?? 'song') === 'song'
  const position = (wasSong && readSavedProgress()) || {
    progress: (wasSong && old.playerProgress?.progress) || 0,
    accumulated: (wasSong && old.listenTime?.accumulated) || 0,
  }
  const now = usePlaybackStore.getState()
  usePlaybackStore.setState({
    loopState: player.loopState ?? now.loopState,
    volume: player.volume ?? now.volume,
    duration: (wasSong && player.currentDuration) || 0,
    listened: player.hasScrobbledTheCurrentTrack ?? false,
    // A resumed song is announced to the server again ("now playing").
    announced: false,
  })
  usePositionStore.setState({
    progress: position.progress,
    accumulated: position.accumulated,
  })
  useQueueStore.setState({
    isShuffleActive: player.isShuffleActive ?? false,
    source: player.playbackContext?.source ?? null,
  })
  usePlayerSettingsStore.setState((settings) => {
    merge(settings, old.settings)
    // The no-CORS fallback (EQ/visualizer off) is per session only.
    settings.replayGain.values.error = isAudioGraphFallbackActive()
  })
  resumeForOlder = {
    progress: position.progress,
    accumulated: position.accumulated,
  }
  return { entry: 'entry' in position ? position.entry : undefined }
}

/** The queue and its position, as they were when the app closed. */
async function restoreQueue(entry: string | undefined) {
  const { isShuffleActive } = useQueueStore.getState()
  const q = await readSavedQueue(isShuffleActive)
  // Something was played before the saved queue was read: that stays.
  if (useQueueStore.getState().currentList.length) return
  if (!q.currentList.length) {
    change(usePositionStore, { progress: 0, accumulated: 0 })
    return
  }
  together(() => {
    let place = q
    // The app was killed between a song change and saving the place: the
    // position says which song it belongs to.
    if (entry && songAt(q)?.queueKey !== entry) {
      const index = entryIndex(q.currentList, { queueKey: entry } as never)
      if (index >= 0) place = { ...q, currentSongIndex: index }
      else change(usePositionStore, { progress: 0, accumulated: 0 })
    }
    useQueueStore.setState(queueState(place))
  })
}

const followQueue = (q: Queue) => saveQueue(q)

/** Resolves when the saved queue is back. */
export let restored: Promise<void> = Promise.resolve()

export function startSaving() {
  const { entry } = restoreStore()

  usePlayerSettingsStore.subscribe(saveStoreSoon)
  usePlaybackStore.subscribe((s, prev) => {
    if (s.isPlaying !== prev.isPlaying) noteJump()
    saveStoreSoon()
  })
  usePositionStore.subscribe((s, prev) => {
    // A seek: more than a normal second's step.
    if (Math.abs(s.progress - prev.progress) > 2) noteJump()
    else saveProgressSoon(false)
  })
  useQueueStore.subscribe((s, prev) => {
    if (s.currentSong.queueKey !== prev.currentSong.queueKey) noteJump()
    saveStoreSoon()
  })

  restored = restoreQueue(entry)
    .catch((error) => logger.error('[queue] not restored', error))
    .then(() => {
      // From here on every change of the queue is saved. Once now, too: a
      // queue of 0.7.5 moves into the new database.
      const lists = ({
        currentList,
        originalList,
        shuffledList,
        currentSongIndex,
        originalSongIndex,
      }: Queue) => [
        currentList,
        originalList,
        shuffledList,
        currentSongIndex,
        originalSongIndex,
      ]
      let last = lists(EMPTY_QUEUE)
      const follow = () => {
        const q = useQueueStore.getState()
        const next = lists(q)
        if (next.every((v, i) => v === last[i])) return
        last = next
        followQueue(q)
      }
      useQueueStore.subscribe(follow)
      follow()
    })

  window.addEventListener('pagehide', saveProgressOnClose)
}

let jumping = false
/** The position is saved once all of this command's changes are in. */
function noteJump() {
  if (jumping) return
  jumping = true
  queueMicrotask(() => {
    jumping = false
    const { progress, accumulated } = usePositionStore.getState()
    resumeForOlder = { progress, accumulated }
    saveProgressSoon(true)
    saveStoreSoon()
  })
}
