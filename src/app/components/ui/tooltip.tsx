import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import * as React from 'react'

import { mergeRefs, useGlassNode } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'

const TooltipProvider = TooltipPrimitive.Provider

const Tooltip = TooltipPrimitive.Root

const TooltipTrigger = TooltipPrimitive.Trigger

/**
 * Every tooltip in the app. In Liquid Glass (follow-up 3) it is a small
 * capsule of clear glass, like the player bar and the menus: bending at the
 * rim with the rainbow edge, almost no blur, a light dark tint for the text.
 */
const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => {
  const [glassRef, glassClasses] = useGlassNode({
    thickness: 'tip',
    variant: 'clear',
  })
  const mergedRef = React.useMemo(
    () => mergeRefs(ref, glassRef),
    [ref, glassRef],
  )
  return (
    <TooltipPrimitive.Content
      ref={mergedRef}
      sideOffset={sideOffset}
      className={cn(
        'cp-frost cp-frost-clear z-50 overflow-hidden rounded-md px-3 py-1.5 text-sm animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
        glassClasses && `${glassClasses} lg-tooltip relative`,
        className,
      )}
      {...props}
    />
  )
})
TooltipContent.displayName = TooltipPrimitive.Content.displayName

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
