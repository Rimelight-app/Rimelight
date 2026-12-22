import clsx from 'clsx'
import { RefObject, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ProgressSlider } from '@/app/components/ui/slider'
import { useSeek, useSpokenTime } from '@/app/hooks/use-seek'
import { podcasts } from '@/service/podcasts'
import {
  usePlayerActions,
  usePlayerDuration,
  usePlayerMediaType,
  usePlayerProgress,
  usePlayerSonglist,
} from '@/store/player.store'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'
import { logger } from '@/utils/logger'

interface PlayerProgressProps {
  audioRef: RefObject<HTMLAudioElement>
}

export function PlayerProgress({ audioRef }: PlayerProgressProps) {
  const { t } = useTranslation()
  const spoken = useSpokenTime()
  const progress = usePlayerProgress()
  const currentDuration = usePlayerDuration()
  const { currentList, podcastList, currentSongIndex } = usePlayerSonglist()
  const { isSong, isPodcast } = usePlayerMediaType()
  const { setUpdatePodcastProgress, getCurrentPodcastProgress } =
    usePlayerActions()
  const { preview, seekable, bind } = useSeek(() => audioRef.current)

  const isEmpty = isSong && currentList.length === 0

  const songDuration = useMemo(
    () => convertSecondsToTime(currentDuration ?? 0),
    [currentDuration],
  )

  // Used to save listening progress to backend every 30 seconds
  useEffect(() => {
    if (!isPodcast || !podcastList) return
    if (progress === 0) return

    const send = (progress / 30) % 1 === 0
    if (!send) return

    const podcast = podcastList[currentSongIndex] ?? null
    if (!podcast) return

    const podcastProgress = getCurrentPodcastProgress()
    if (progress === podcastProgress) return

    setUpdatePodcastProgress(progress)

    podcasts
      .saveEpisodeProgress(podcast.id, progress)
      .then(() => {
        logger.info('Progress sent:', progress)
      })
      .catch((error) => {
        logger.error('Error sending progress', error)
      })
  }, [
    currentSongIndex,
    getCurrentPodcastProgress,
    isPodcast,
    podcastList,
    progress,
    setUpdatePodcastProgress,
  ])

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
      {!isEmpty || isPodcast ? (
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
