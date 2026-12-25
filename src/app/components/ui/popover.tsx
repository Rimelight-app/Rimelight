import * as PopoverPrimitive from '@radix-ui/react-popover'
import * as React from 'react'

import { mergeRefs, useGlassNode } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'

/** A pop-over is called what its button is called (0.8.0). */
const TriggerId = React.createContext<string | undefined>(undefined)

const Popover = (
  props: React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Root>,
) => (
  <TriggerId.Provider value={React.useId()}>
    <PopoverPrimitive.Root {...props} />
  </TriggerId.Provider>
)

const PopoverTrigger = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>
>((props, ref) => (
  <PopoverPrimitive.Trigger
    ref={ref}
    id={React.useContext(TriggerId)}
    {...props}
  />
))

PopoverTrigger.displayName = PopoverPrimitive.Trigger.displayName

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'center', sideOffset = 4, ...props }, ref) => {
  // Liquid Glass (0.7.0): clear glass with its own lens; nothing in other themes.
  const [glassRef, glassCls] = useGlassNode({
    thickness: 'thick',
    variant: 'clear',
  })
  const mergedRef = React.useMemo(
    () => mergeRefs(ref, glassRef),
    [ref, glassRef],
  )
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={mergedRef}
        aria-labelledby={React.useContext(TriggerId)}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'cp-frost cp-frost-clear z-50 w-72 rounded-md p-4 outline-none cp-surface',
          className,
          glassCls && `${glassCls} lg-popover`,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
})

PopoverContent.displayName = PopoverPrimitive.Content.displayName

export { Popover, PopoverContent, PopoverTrigger }
