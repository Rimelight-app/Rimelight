import { shallow } from 'zustand/shallow'
import { usePlayerStore } from '@/store/player.store'
import { isDesktop } from '@/utils/desktop'
import { playNextSong, playPrevSong, togglePlayPause } from './commands'
import { startEngine } from './engine'
import { startCountingListens } from './listens'
import { startSaving } from './save'

/** Tray, taskbar buttons and media keys: they command, and show four flags. */
function followDesktop() {
  if (!isDesktop()) return
  window.api.playerStateListener((action) => {
    if (action === 'togglePlayPause') togglePlayPause()
    if (action === 'skipBackwards') playPrevSong()
    if (action === 'skipForward') playNextSong()
  })
  usePlayerStore.subscribe(
    ({ playerState, songlist }) => ({
      isPlaying: playerState.isPlaying,
      hasPrevious: playerState.hasPrev,
      hasNext: playerState.hasNext,
      hasSonglist: songlist.currentList.length >= 1,
    }),
    (flags) => window.api.updatePlayerState(flags),
    { equalityFn: shallow, fireImmediately: true },
  )
}

/**
 * Before anything is shown: the saved settings, volume and position are back
 * at once, the queue a moment later.
 */
export function startPlayer() {
  startSaving()
  startCountingListens()
  followDesktop()
}

/** Once it is known which engine this session uses. */
export const startSound = startEngine
