import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import * as React from 'react'
import { flushSync } from 'react-dom'

import { mergeRefs, useGlassNode } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'

const TooltipProvider = TooltipPrimitive.Provider

const Tooltip = TooltipPrimitive.Root

const TooltipTrigger = TooltipPrimitive.Trigger

/**
 * For Radix every open tooltip is a layer, and only the topmost layer hears
 * Escape: with the pointer at rest on a button of the fullscreen player, the
 * key closed the button's tooltip and not the player (until 0.7.5). So a
 * tooltip goes away before the others hear the key. Until it opens again.
 */
export function useStepsAsideForEscape(
  open: boolean,
  { dragging = false, close }: { dragging?: boolean; close?: () => void } = {},
) {
  const [aside, setAside] = React.useState(false)
  React.useEffect(() => {
    if (!open) {
      setAside(false)
      return
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || dragging) return
      flushSync(() => {
        close?.()
        setAside(true)
      })
    }
    // Radix listens on the document, also in the capture phase: before that.
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open, dragging, close])
  return aside
}

/**
 * What Radix's tooltips say to each other when one opens: the others close.
 * Only taking the content away would leave the tooltip "open": it is the
 * content that notices when the pointer leaves, so it never showed again.
 */
const closeTooltips = () =>
  document.dispatchEvent(new CustomEvent('tooltip.open'))

/**
 * Every tooltip in the app. In Liquid Glass (follow-up 3) it is a small
 * capsule of clear glass, like the player bar and the menus: bending at the
 * rim with the rainbow edge, almost no blur, a light dark tint for the text.
 */
const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content> & {
    /** Off where the content is always mounted (not in a TooltipPortal). */
    stepsAside?: boolean
  }
>(({ className, sideOffset = 4, stepsAside = true, ...props }, ref) => {
  const aside = useStepsAsideForEscape(stepsAside, { close: closeTooltips })
  const [glassRef, glassClasses] = useGlassNode({
    thickness: 'tip',
    variant: 'clear',
  })
  const mergedRef = React.useMemo(
    () => mergeRefs(ref, glassRef),
    [ref, glassRef],
  )
  if (aside) return null
  return (
    <TooltipPrimitive.Content
      ref={mergedRef}
      sideOffset={sideOffset}
      className={cn(
        'cp-frost cp-frost-clear z-50 overflow-hidden rounded-md px-3 py-1.5 text-sm cp-surface cp-tip',
        glassClasses && `${glassClasses} lg-tooltip relative`,
        className,
      )}
      {...props}
    />
  )
})
TooltipContent.displayName = TooltipPrimitive.Content.displayName

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
