import { subscribeWithSelector } from 'zustand/middleware'
import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'
import {
  LoopState,
  type PlaybackError,
  type PlaybackSource,
} from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import { EMPTY_QUEUE, type Queue, songAt } from './queue-rules'

/**
 * What is playing, in four small stores (0.8.0; until 0.7.5 all of it, the
 * settings and the open panels were one store, and everything that followed
 * any of it woke up for every second of a song). Only commands.ts writes to
 * them. Screens read them through the hooks in store/player.store.ts.
 */

const NO_SONG = {} as ISong

export interface QueueState extends Queue {
  /** Always the song at the queue's place; {} when the queue is empty. */
  currentSong: ISong
  /** What was played: the album, playlist … whose card shows "playing". */
  source: PlaybackSource | null
}

export const useQueueStore = createWithEqualityFn<QueueState>()(
  subscribeWithSelector<QueueState>(() => ({
    ...EMPTY_QUEUE,
    currentSong: NO_SONG,
    source: null,
  })),
  shallow,
)

/** The queue with its song: they change together, never one after the other. */
export const queueState = (q: Queue): Omit<QueueState, 'source'> => ({
  currentList: q.currentList,
  originalList: q.originalList,
  shuffledList: q.shuffledList,
  currentSongIndex: q.currentSongIndex,
  originalSongIndex: q.originalSongIndex,
  isShuffleActive: q.isShuffleActive,
  currentSong: songAt(q) ?? NO_SONG,
})

export interface PlaybackState {
  isPlaying: boolean
  loopState: LoopState
  /** 0–100. */
  volume: number
  /** Seconds, whole. */
  duration: number
  /** What plays (an <audio> or mpv's stand-in), while there is a queue. */
  element: HTMLAudioElement | null
  /** "Now playing" was sent for this song. */
  announced: boolean
  /** The listen was sent for this song. */
  listened: boolean
  error: PlaybackError | null
}

export const usePlaybackStore = createWithEqualityFn<PlaybackState>()(
  subscribeWithSelector<PlaybackState>(() => ({
    isPlaying: false,
    loopState: LoopState.Off,
    volume: 100,
    duration: 0,
    element: null,
    announced: false,
    listened: false,
    error: null,
  })),
  shallow,
)

/** The only part that changes every second while playing. */
export interface PositionState {
  /** Whole seconds. */
  progress: number
  /** How long this song has really been listened to. */
  accumulated: number
}

export const usePositionStore = createWithEqualityFn<PositionState>()(
  subscribeWithSelector(() => ({ progress: 0, accumulated: 0 })),
  shallow,
)

/** Writes only what is different: no change, nobody wakes up. */
export function change<T extends object>(
  store: { getState: () => T; setState: (next: Partial<T>) => void },
  next: Partial<T>,
) {
  const now = store.getState()
  for (const key in next)
    if (!Object.is(now[key], next[key])) {
      store.setState(next)
      return
    }
}

// ---------------------------------------------------------------- together

let depth = 0
const afterwards = new Set<() => void>()

/**
 * One command, one change: `fn` may write to several stores, and whoever
 * follows them together (`once`) hears about it once, when all is in place.
 */
export function together<T>(fn: () => T): T {
  depth++
  try {
    return fn()
  } finally {
    depth--
    if (depth === 0) for (const run of [...afterwards]) run()
  }
}

/** Calls `fn` after every change of the three stores, once per command. */
export function onPlayback(fn: () => void) {
  let waiting = false
  const run = () => {
    if (!waiting) return
    waiting = false
    fn()
  }
  const changed = () => {
    waiting = true
    if (depth === 0) run()
  }
  afterwards.add(run)
  const offs = [
    useQueueStore.subscribe(changed),
    usePlaybackStore.subscribe(changed),
    usePositionStore.subscribe(changed),
  ]
  return () => {
    afterwards.delete(run)
    for (const off of offs) off()
  }
}
