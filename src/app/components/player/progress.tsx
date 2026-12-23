import clsx from 'clsx'
import { RefObject, useMemo } from 'react'
import { ProgressSlider } from '@/app/components/ui/slider'
import { useSeek, useSpokenTime } from '@/app/hooks/use-seek'
import { useTranslation } from '@/i18n'
import {
  usePlayerDuration,
  usePlayerProgress,
  usePlayerSonglist,
} from '@/store/player.store'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'

interface PlayerProgressProps {
  audioRef: RefObject<HTMLAudioElement | null>
}

export function PlayerProgress({ audioRef }: PlayerProgressProps) {
  const { t } = useTranslation()
  const spoken = useSpokenTime()
  const progress = usePlayerProgress()
  const currentDuration = usePlayerDuration()
  const { currentList } = usePlayerSonglist()
  const { preview, seekable, bind } = useSeek(() => audioRef.current)

  const isEmpty = currentList.length === 0

  const songDuration = useMemo(
    () => convertSecondsToTime(currentDuration ?? 0),
    [currentDuration],
  )

  const now = preview ?? progress
  // Both times get the room an hour-long song needs from its start, so the
  // bar and the buttons don't move when it passes 59:59.
  const time = clsx(
    'text-xs text-muted-foreground tabular-nums',
    currentDuration >= 3600 ? 'min-w-14' : 'min-w-10',
  )

  return (
    <div
      className={clsx(
        'flex w-full justify-center items-center gap-2',
        isEmpty && 'opacity-50',
      )}
    >
      <small
        className={clsx(time, 'text-right')}
        data-testid="player-current-time"
      >
        {convertSecondsToTime(now)}
      </small>
      {!isEmpty ? (
        <ProgressSlider
          defaultValue={[0]}
          value={[now]}
          live={{ duration: currentDuration, seeking: preview !== null }}
          tooltipTransformer={convertSecondsToTime}
          max={currentDuration}
          step={1}
          className="cursor-pointer w-[32rem]"
          disabled={!seekable}
          thumbLabel={t('rimelight.seek.label')}
          thumbValueText={spoken(now, currentDuration)}
          {...bind}
          data-testid="player-progress-slider"
        />
      ) : (
        <ProgressSlider
          defaultValue={[0]}
          max={100}
          step={1}
          disabled={true}
          className="cursor-pointer w-[32rem] pointer-events-none"
        />
      )}
      <small
        className={clsx(time, 'text-left')}
        data-testid="player-duration-time"
      >
        {songDuration}
      </small>
    </div>
  )
}
