import { nextGaplessSong, repeatOf } from '@/service/gapless-rules'
import { useSleepTimer } from '@/store/audio-fx.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import type { ISong } from '@/types/responses/song'
import { usePlaybackStore, useQueueStore } from './stores'

/** The song that comes next (gapless-rules.ts), for both engines. */
export function storeNextSong(): ISong | null {
  const { currentList, currentSongIndex } = useQueueStore.getState()
  return nextGaplessSong({
    enabled: useRimelightSettings.getState().gapless,
    list: currentList,
    index: currentSongIndex,
    repeat: repeatOf(usePlaybackStore.getState().loopState),
    sleepAfterSong: useSleepTimer.getState().until === 'track',
  })
}
