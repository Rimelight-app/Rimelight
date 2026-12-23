import { scrobble } from '@/service/scrobble'
import { LoopState } from '@/types/playerContext'
import {
  change,
  usePlaybackStore,
  usePositionStore,
  useQueueStore,
} from './stores'

/**
 * Counts how long the playing song has really been listened to, and tells the
 * server: "now playing" after the first second, the listen after half of the
 * song or 4 minutes, as Last.fm asks for.
 */
const FOUR_MINUTES = 60 * 4

export function startCountingListens() {
  usePositionStore.subscribe(({ progress }, { progress: before }) => {
    if (progress === before) return
    const { currentSong } = useQueueStore.getState()
    if (!currentSong.id) return
    const { duration } = currentSong
    const { isPlaying, loopState } = usePlaybackStore.getState()

    if (progress >= 1 && before < 1 && !usePlaybackStore.getState().announced) {
      change(usePlaybackStore, { announced: true })
      scrobble.send(currentSong, false)
    }

    // Looping the same track (repeat one) jumps back to the start without a
    // song change: treat it as a new listen.
    if (
      before > 5 &&
      progress <= 1 &&
      duration > 0 &&
      before >= duration - 3 &&
      loopState === LoopState.One
    ) {
      change(usePositionStore, { accumulated: 0 })
      change(usePlaybackStore, { listened: false, announced: false })
    }

    const step = progress - before
    if (isPlaying && step > 0 && step <= 2)
      usePositionStore.setState((s) => ({ accumulated: s.accumulated + step }))

    const { accumulated } = usePositionStore.getState()
    if (
      duration > 0 &&
      accumulated >= Math.min(duration / 2, FOUR_MINUTES) &&
      !usePlaybackStore.getState().listened
    ) {
      change(usePlaybackStore, { listened: true })
      scrobble.send(currentSong, true)
    }
  })
}
