import clsx from 'clsx'
import { Repeat, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import { ComponentPropsWithoutRef, useEffect } from 'react'
import { PlayPauseIcon } from '@/app/components/icons/play-pause-icon'
import RepeatOne from '@/app/components/icons/repeat-one'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { isPageOff, usePlayerHotkeys } from '@/app/hooks/use-audio-hotkeys'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { shortcuts } from '@/shortcuts'
import { setFullscreen } from '@/store/panels.store'
import {
  usePlayerActions,
  usePlayerIsPlaying,
  usePlayerLoop,
  usePlayerPrevAndNext,
  usePlayerShuffle,
} from '@/store/player.store'
import { LoopState } from '@/types/playerContext'
import { ISong } from '@/types/responses/song'
import { manageMediaSession } from '@/utils/setMediaSession'

interface PlayerControlsProps {
  song: ISong | undefined
}

export function PlayerControls({ song }: PlayerControlsProps) {
  const { t } = useTranslation()
  const isShuffleActive = usePlayerShuffle()
  const { hasPrev, hasNext } = usePlayerPrevAndNext()
  const loopState = usePlayerLoop()
  const isPlaying = usePlayerIsPlaying()
  const {
    isPlayingOneSong,
    toggleShuffle,
    toggleLoop,
    togglePlayPause,
    playPrevSong,
    playNextSong,
  } = usePlayerActions()
  const { useAudioHotkeys } = usePlayerHotkeys()

  useAudioHotkeys(shortcuts.play.keys, togglePlayPause)
  useAudioHotkeys(shortcuts.previous.keys, playPrevSong)
  useAudioHotkeys(shortcuts.next.keys, playNextSong)
  useAudioHotkeys(shortcuts.shuffle.keys, toggleShuffle)
  useAudioHotkeys(shortcuts.repeat.keys, toggleLoop)
  // Not over an open dialog or menu: the cover can't be clicked then, either.
  useAudioHotkeys(shortcuts.fullscreen.keys, () => {
    if (!isPageOff()) setFullscreen(true)
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: isPlaying needed to trigger
  useEffect(() => {
    manageMediaSession.setHandlers()
  }, [isPlaying])

  const shuffleTooltip = isShuffleActive
    ? t('player.tooltips.shuffle.disable')
    : t('player.tooltips.shuffle.enable')

  const previousTooltip = t('player.tooltips.previous')
  const nextTooltip = t('player.tooltips.next')

  const playTooltip = isPlaying
    ? t('player.tooltips.pause')
    : t('player.tooltips.play')

  const repeatTooltips = {
    0: t('player.tooltips.repeat.enable'),
    1: t('player.tooltips.repeat.enableOne'),
    2: t('player.tooltips.repeat.disable'),
  }
  const repeatTooltip = repeatTooltips[loopState]

  const cannotGotoNextSong = !hasNext && loopState !== LoopState.All

  return (
    <div className="flex w-full gap-1 justify-center items-center mb-1">
      <PlayerButton
        className={clsx(isShuffleActive && 'player-button-active')}
        disabled={!song || isPlayingOneSong() || !hasNext}
        onClick={toggleShuffle}
        aria-pressed={isShuffleActive}
        data-testid="player-button-shuffle"
        tooltip={shuffleTooltip}
      >
        <Shuffle
          className={clsx(
            isShuffleActive ? 'text-primary' : 'text-secondary-foreground',
          )}
        />
      </PlayerButton>

      <PlayerButton
        disabled={!song || !hasPrev}
        onClick={playPrevSong}
        data-testid="player-button-prev"
        tooltip={previousTooltip}
      >
        <SkipBack className="text-secondary-foreground fill-secondary-foreground" />
      </PlayerButton>

      <PlayerButton
        variant="default"
        disabled={!song}
        onClick={togglePlayPause}
        data-testid={`player-button-${isPlaying ? 'pause' : 'play'}`}
        tooltip={playTooltip}
      >
        <PlayPauseIcon playing={isPlaying} />
      </PlayerButton>

      <PlayerButton
        disabled={!song || cannotGotoNextSong}
        onClick={playNextSong}
        data-testid="player-button-next"
        tooltip={nextTooltip}
      >
        <SkipForward className="text-secondary-foreground fill-secondary-foreground" />
      </PlayerButton>

      <PlayerButton
        className={clsx(loopState !== LoopState.Off && 'player-button-active')}
        disabled={!song}
        onClick={toggleLoop}
        aria-pressed={loopState !== LoopState.Off}
        data-testid="player-button-loop"
        tooltip={repeatTooltip}
      >
        {loopState === LoopState.Off && (
          <Repeat className="text-secondary-foreground" />
        )}
        {loopState === LoopState.All && <Repeat className="text-primary" />}
        {loopState === LoopState.One && <RepeatOne className="text-primary" />}
      </PlayerButton>
    </div>
  )
}

type PlayerButtonProps = ComponentPropsWithoutRef<typeof Button> & {
  tooltip: string
}

function PlayerButton({ className, tooltip, ...props }: PlayerButtonProps) {
  return (
    <SimpleTooltip text={tooltip}>
      <Button
        variant="ghost"
        className={cn(
          'relative rounded-full size-10 p-0 [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0',
          className,
        )}
        aria-label={tooltip}
        {...props}
      />
    </SimpleTooltip>
  )
}
