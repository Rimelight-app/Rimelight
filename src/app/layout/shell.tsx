import { ComponentProps } from 'react'
import { TooltipProvider } from '@/app/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** The window below the header and above the player bar. */
export function Shell({
  className,
  children,
  ...props
}: ComponentProps<'div'>) {
  return (
    <TooltipProvider delayDuration={0}>
      <div
        data-slot="shell"
        className={cn('flex pt-header pb-player w-full h-full', className)}
        {...props}
      >
        {children}
      </div>
    </TooltipProvider>
  )
}

/** The page's place in it, between the rail and the right-hand panel. */
export function PageInset({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="page-inset"
      className={cn('relative flex w-full flex-1 flex-col', className)}
      {...props}
    />
  )
}
