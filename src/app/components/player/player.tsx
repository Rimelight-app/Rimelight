import { memo, useRef } from 'react'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import { MiniPlayerButton } from '@/app/components/mini-player/button'
import { TrackInfo } from '@/app/components/player/track-info'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store/app.store'
import { useIsMpvSession } from '@/store/bitperfect.store'
import { usePlayerSonglist } from '@/store/player.store'
import { hasPiPSupport } from '@/utils/browser'
import { PlayerControls } from './controls'
import { PlayerExpandButton } from './expand-button'
import { PlayerLikeButton } from './like-button'
import { PlayerLyricsButton } from './lyrics-button'
import { MediaSessionKeeper } from './media-session-keeper'
import { PlayerProgress } from './progress'
import { PlayerQueueButton } from './queue-button'
import { SleepTimerButton } from './sleep-timer'
import { PlayerVolume } from './volume'

const MemoTrackInfo = memo(TrackInfo)
const MemoPlayerControls = memo(PlayerControls)
const MemoPlayerProgress = memo(PlayerProgress)
const MemoPlayerLikeButton = memo(PlayerLikeButton)
const MemoPlayerQueueButton = memo(PlayerQueueButton)
const MemoPlayerVolume = memo(PlayerVolume)
const MemoPlayerExpandButton = memo(PlayerExpandButton)
const MemoLyricsButton = memo(PlayerLyricsButton)
const MemoMiniPlayerButton = memo(MiniPlayerButton)

/** The player bar. The sound itself is playback/engine.ts. */
export function Player() {
  const hideFavoritesSection = useAppStore().pages.hideFavoritesSection
  // Liquid Glass (0.7.0): the bar is a floating glass capsule.
  const barRef = useRef<HTMLElement>(null)
  // Clear glass (Hristo, 15 Dec 2026): what passes under it stays sharp.
  const glass = useGlass(barRef, { thickness: 'bar', variant: 'clear' })
  const { currentList, currentSongIndex } = usePlayerSonglist()
  const song = currentList[currentSongIndex]
  const mpv = useIsMpvSession()

  return (
    <footer
      ref={barRef}
      className={
        glass === 'off'
          ? 'cp-player-bar glass-panel h-[76px] flex items-center fixed bottom-3 left-3 right-3 z-40 rounded-[22px]'
          : cn(
              'cp-player-bar h-[76px] flex items-center fixed bottom-3 left-3 right-3 z-40 rounded-full',
              glassClass(glass, 'bar', 'clear'),
            )
      }
    >
      <div className="w-full h-full grid grid-cols-player gap-2 pl-3 pr-4">
        {/* Track Info */}
        <div className="flex items-center gap-2 w-full">
          <MemoTrackInfo song={song} />
        </div>
        {/* Main Controls */}
        <div className="col-span-2 flex flex-col justify-center items-center px-4 gap-1">
          <MemoPlayerControls song={song} />
          <MemoPlayerProgress />
        </div>
        {/* Remain Controls and Volume */}
        <div className="flex items-center w-full justify-end">
          <div className="flex items-center gap-1">
            {!hideFavoritesSection && <MemoPlayerLikeButton disabled={!song} />}
            <MemoLyricsButton disabled={!song} />
            <MemoPlayerQueueButton disabled={!song} />
            <SleepTimerButton />
            <MemoPlayerVolume disabled={!song} />
            <MemoPlayerExpandButton disabled={!song} />
            {hasPiPSupport && <MemoMiniPlayerButton />}
          </div>
        </div>
      </div>

      {mpv && <MediaSessionKeeper />}
    </footer>
  )
}
