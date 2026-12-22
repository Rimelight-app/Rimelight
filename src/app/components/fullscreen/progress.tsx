import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { ProgressSlider } from '@/app/components/ui/slider'
import { useSeek, useSpokenTime } from '@/app/hooks/use-seek'
import {
  usePlayerDuration,
  usePlayerProgress,
  usePlayerRef,
} from '@/store/player.store'
import { convertSecondsToTime } from '@/utils/convertSecondsToTime'

export function FullscreenProgress() {
  const { t } = useTranslation()
  const spoken = useSpokenTime()
  const progress = usePlayerProgress()
  const audioPlayerRef = usePlayerRef()
  const currentDuration = usePlayerDuration()
  const { preview, seekable, bind } = useSeek(() => audioPlayerRef)

  const now = preview ?? progress
  // Both times get the room an hour-long song needs from its start, so the
  // bar doesn't move when it passes 59:59.
  const time = clsx(
    'text-[13px] tabular-nums text-white/60',
    currentDuration >= 3600 ? 'min-w-[58px]' : 'min-w-[48px]',
  )

  return (
    <div className="flex items-center gap-3">
      <div className={clsx(time, 'text-right')}>
        {convertSecondsToTime(now)}
      </div>

      <ProgressSlider
        variant="secondary"
        defaultValue={[0]}
        value={[now]}
        live={{ duration: currentDuration, seeking: preview !== null }}
        tooltipTransformer={convertSecondsToTime}
        max={currentDuration}
        step={1}
        disabled={!seekable}
        className="w-full h-5"
        thumbLabel={t('rimelight.seek.label')}
        thumbValueText={spoken(now, currentDuration)}
        {...bind}
        data-testid="fullscreen-progress-slider"
      />

      <div className={clsx(time, 'text-left')}>
        {convertSecondsToTime(currentDuration ?? 0)}
      </div>
    </div>
  )
}
