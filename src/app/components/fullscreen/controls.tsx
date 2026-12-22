import { clsx } from 'clsx'
import { Repeat, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Fragment } from 'react/jsx-runtime'
import { PlayPauseIcon } from '@/app/components/icons/play-pause-icon'
import RepeatOne from '@/app/components/icons/repeat-one'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import {
  usePlayerActions,
  usePlayerIsPlaying,
  usePlayerLoop,
  usePlayerPrevAndNext,
  usePlayerShuffle,
} from '@/store/player.store'
import { LoopState } from '@/types/playerContext'

export function FullscreenControls() {
  const isPlaying = usePlayerIsPlaying()
  const isShuffleActive = usePlayerShuffle()
  const loopState = usePlayerLoop()
  const { hasPrev, hasNext } = usePlayerPrevAndNext()
  const {
    isPlayingOneSong,
    toggleShuffle,
    playNextSong,
    playPrevSong,
    togglePlayPause,
    toggleLoop,
  } = usePlayerActions()
  const { t } = useTranslation()
  const tip = 'player.tooltips'
  const shuffleLabel = t(
    `${tip}.shuffle.${isShuffleActive ? 'disable' : 'enable'}`,
  )
  const playLabel = t(`${tip}.${isPlaying ? 'pause' : 'play'}`)
  const loopLabel = t(
    `${tip}.repeat.${loopState === LoopState.Off ? 'enable' : loopState === LoopState.All ? 'enableOne' : 'disable'}`,
  )

  return (
    <Fragment>
      <SimpleTooltip text={shuffleLabel}>
        <Button
          size="icon"
          variant="ghost"
          data-state={isShuffleActive && 'active'}
          className={clsx(
            buttonsStyle.secondary,
            isShuffleActive && buttonsStyle.activeDot,
          )}
          style={{ ...buttonsStyle.style }}
          onClick={() => toggleShuffle()}
          aria-label={shuffleLabel}
          aria-pressed={isShuffleActive}
          disabled={isPlayingOneSong() || !hasNext}
        >
          <Shuffle className={buttonsStyle.secondaryIcon} />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip text={t(`${tip}.previous`)}>
        <Button
          size="icon"
          variant="ghost"
          className={buttonsStyle.secondary}
          style={{ ...buttonsStyle.style }}
          onClick={() => playPrevSong()}
          aria-label={t(`${tip}.previous`)}
          disabled={!hasPrev}
        >
          <SkipBack className={buttonsStyle.secondaryIconFilled} />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip text={playLabel}>
        <Button
          size="icon"
          variant="link"
          className={buttonsStyle.main}
          style={{ ...buttonsStyle.style }}
          onClick={() => togglePlayPause()}
          aria-label={playLabel}
        >
          <PlayPauseIcon
            playing={isPlaying}
            strokeWidth={1.5}
            className={buttonsStyle.mainIcon}
          />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip text={t(`${tip}.next`)}>
        <Button
          size="icon"
          variant="ghost"
          className={buttonsStyle.secondary}
          style={{ ...buttonsStyle.style }}
          onClick={() => playNextSong()}
          aria-label={t(`${tip}.next`)}
          disabled={!hasNext && loopState !== LoopState.All}
        >
          <SkipForward className={buttonsStyle.secondaryIconFilled} />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip text={loopLabel}>
        <Button
          size="icon"
          variant="ghost"
          data-state={loopState !== LoopState.Off && 'active'}
          className={clsx(
            buttonsStyle.secondary,
            loopState !== LoopState.Off && buttonsStyle.activeDot,
          )}
          onClick={() => toggleLoop()}
          aria-label={loopLabel}
          aria-pressed={loopState !== LoopState.Off}
          style={{ ...buttonsStyle.style }}
        >
          {loopState === LoopState.Off && (
            <Repeat className={buttonsStyle.secondaryIcon} />
          )}
          {loopState === LoopState.All && (
            <Repeat className={buttonsStyle.secondaryIcon} />
          )}
          {loopState === LoopState.One && (
            <RepeatOne className={buttonsStyle.secondaryIcon} />
          )}
        </Button>
      </SimpleTooltip>
    </Fragment>
  )
}

export const buttonsStyle = {
  main: 'size-[76px] shrink-0 rounded-full bg-white text-[#121216] hover:bg-white shadow-[0_14px_36px_-12px_rgb(0_0_0/0.6)] transition-shadow hover:shadow-[0_14px_40px_-10px_rgb(0_0_0/0.75)]',
  mainIcon: 'size-7 fill-current',
  secondary:
    'relative size-[52px] shrink-0 rounded-full text-white/75 hover:text-white data-[state=active]:text-white hover:bg-white/10 transition-[color,background-color] duration-200',
  secondaryIcon: 'size-[26px]',
  secondaryIconFilled: 'size-[26px] fill-current',
  activeDot: 'player-button-active',
  style: {
    backfaceVisibility: 'hidden' as const,
  },
}
