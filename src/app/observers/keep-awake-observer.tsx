import { useEffect } from 'react'
import {
  createKeepAwakeSwitch,
  shouldKeepAwake,
} from '@/service/keep-awake-rules'
import { usePlayerStore } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'

type PlayerState = ReturnType<typeof usePlayerStore.getState>

function hasMedia(s: PlayerState) {
  const i = s.songlist.currentSongIndex
  const { mediaType } = s.playerState
  if (mediaType === 'radio') return Boolean(s.songlist.radioList[i])
  if (mediaType === 'podcast') return Boolean(s.songlist.podcastList[i])
  return Boolean(s.songlist.currentList[i])
}

/**
 * Keeps the computer from going to sleep while music plays (both engines,
 * from the player store). With the mpv engine Chromium only plays a silent
 * loop, which gives it no reason to hold a wake lock of its own.
 */
export function KeepAwakeObserver() {
  const enabled = useRimelightSettings((s) => s.keepAwake)

  useEffect(() => {
    if (!enabled || !window.api?.setKeepAwake) return
    const send = window.api.setKeepAwake
    const sw = createKeepAwakeSwitch(send, {
      set: (fn, ms) => window.setTimeout(fn, ms),
      clear: (id) => window.clearTimeout(id as number),
    })
    const apply = (s: PlayerState) =>
      sw.update(
        shouldKeepAwake({
          enabled: true,
          playing: s.playerState.isPlaying,
          hasMedia: hasMedia(s),
        }),
      )
    apply(usePlayerStore.getState())
    const unsub = usePlayerStore.subscribe(apply)
    return () => {
      unsub()
      sw.dispose()
    }
  }, [enabled])

  return null
}
