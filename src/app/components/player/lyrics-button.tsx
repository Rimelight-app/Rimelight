import clsx from 'clsx'
import { MicVocalIcon } from 'lucide-react'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useTranslation } from '@/i18n'
import { useLyricsState, useMainDrawerState } from '@/store/player.store'

interface PlayerLyricsButtonProps {
  disabled?: boolean
}

export function PlayerLyricsButton({ disabled }: PlayerLyricsButtonProps) {
  const { t } = useTranslation()
  const { mainDrawerState } = useMainDrawerState()
  const { lyricsState, toggleLyricsAction } = useLyricsState()

  const isActive = mainDrawerState && lyricsState

  function handleClick() {
    toggleLyricsAction()
  }

  return (
    <SimpleTooltip text={t('fullscreen.lyrics')}>
      <Button
        variant="ghost"
        size="icon"
        className={clsx(
          'cp-face rounded-full w-10 h-10 p-2 text-secondary-foreground relative',
          isActive && 'player-button-active',
        )}
        onClick={handleClick}
        disabled={disabled}
        aria-label={t('fullscreen.lyrics')}
        aria-pressed={isActive}
        data-testid="player-lyrics-button"
      >
        <span className="cp-press">
          <MicVocalIcon
            className={clsx('w-4 h-4', isActive && 'text-primary')}
          />
        </span>
      </Button>
    </SimpleTooltip>
  )
}
