import clsx from 'clsx'
import { PictureInPicture2 } from 'lucide-react'
import { useHotkeys } from 'react-hotkeys-hook'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useTranslation } from '@/i18n'
import { toggleMini, useMiniOpen } from '@/service/mini-player'
import { shortcuts } from '@/shortcuts'

/** Opens the mini player (0.8.1), and closes it again. */
export function PlayerMiniButton({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const open = useMiniOpen()
  // It can always be closed; without a song there is nothing to open it for.
  const off = disabled && !open

  // Also while typing, and without a song: Electron's own Ctrl+M minimizes.
  useHotkeys(
    shortcuts.mini.keys,
    (e) => {
      if (!off && !e.repeat) toggleMini()
    },
    { preventDefault: true, enableOnFormTags: true },
  )

  if (!window.api?.mini) return null
  return (
    <SimpleTooltip text={t('rimelight.mini.open')}>
      <Button
        variant="ghost"
        className={clsx(
          'relative h-10 w-10 rounded-full p-2 text-secondary-foreground',
          open && 'player-button-active',
        )}
        disabled={off}
        onClick={toggleMini}
        aria-label={t('rimelight.mini.open')}
        aria-pressed={open}
        data-testid="player-mini-button"
      >
        <PictureInPicture2
          className={clsx('h-4 w-4', open && 'text-primary')}
        />
      </Button>
    </SimpleTooltip>
  )
}
