import { ComponentProps } from 'react'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'

type ShadowHeaderProps = ComponentProps<'div'> & {
  showGlassEffect?: boolean
  fixed?: boolean
}

export function ShadowHeader({
  children,
  className,
  showGlassEffect = true,
  fixed = true,
  ...rest
}: ShadowHeaderProps) {
  // Liquid Glass (0.7.0): the title and its buttons are content: they scroll
  // with the page, under the floating glass (no sticky blurred band).
  const liquid = useIsLiquid()
  if (liquid)
    return (
      <div
        className={cn(
          'flex items-center justify-start px-8 h-[--shadow-header-height]',
          className,
        )}
        {...rest}
      >
        {children}
      </div>
    )

  return (
    <div
      className={cn(
        'flex items-center justify-start px-8 h-[--shadow-header-height] bg-background',
        fixed && 'sticky top-0 left-0 right-0 z-10',
        showGlassEffect &&
          'backdrop-blur-lg supports-[backdrop-filter]:bg-background/80',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}
