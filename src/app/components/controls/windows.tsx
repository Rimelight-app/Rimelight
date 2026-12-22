import i18n from '@/i18n'
import clsx from 'clsx'
import { type HTMLProps } from 'react'
import { useAppWindow } from '@/app/hooks/use-app-window'
import { cn } from '@/lib/utils'
import { ControlButton } from './button'
import { Icons } from './icons'

const regularButton = clsx(
  'min-h-[42px] max-h-[42px] mt-[1px] w-[46px] cursor-default rounded-none bg-transparent',
  'text-foreground hover:bg-border active:bg-border',
  'p-0 flex items-center justify-center',
)

export function Windows({ className, ...props }: HTMLProps<HTMLDivElement>) {
  const { minimizeWindow, maximizeWindow, closeWindow, isMaximized } =
    useAppWindow()

  return (
    <div className={cn('h-header flex p-0', className)} {...props}>
      <ControlButton aria-label={i18n.t('rimelight.names.minimize')}
        onClick={minimizeWindow} className={regularButton}>
        <Icons.minimizeWin />
      </ControlButton>
      <ControlButton aria-label={i18n.t(
          `rimelight.names.${isMaximized ? 'restore' : 'maximize'}`,
        )}
        onClick={maximizeWindow} className={regularButton}>
        {!isMaximized ? <Icons.maximizeWin /> : <Icons.maximizeRestoreWin />}
      </ControlButton>
      <ControlButton
        aria-label={i18n.t('rimelight.names.close')}
        onClick={closeWindow}
        className={clsx(
          regularButton,
          'hover:bg-windows-red hover:text-white active:bg-windows-red/90',
        )}
      >
        <Icons.closeWin />
      </ControlButton>
    </div>
  )
}
