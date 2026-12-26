import * as SliderPrimitive from '@radix-ui/react-slider'
import { clsx } from 'clsx'
import * as React from 'react'
import { flushSync } from 'react-dom'

import { cn } from '@/lib/utils'
import { LiveFill, LiveThumb } from './live-progress'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './tooltip'

type Variant = 'default' | 'secondary'

/**
 * A progress bar that glides with the playback clock (0.7.1): the song's
 * duration, and whether the user is dragging it (then the slider's own fill
 * and thumb follow the pointer, as before).
 */
export type LiveProgress = { duration: number; seeking: boolean }

type SliderProps = React.ComponentPropsWithoutRef<
  typeof SliderPrimitive.Root
> & {
  variant?: Variant
  tooltipValue?: string
  live?: LiveProgress
}

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, tooltipValue, variant = 'default', live, ...rest }, ref) => {
  // The handle is what a screen reader finds, not the bar.
  const { 'aria-label': name, ...props } = rest
  const glide = live && !live.seeking
  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
  }

  const [showTooltip, setShowTooltip] = React.useState(false)

  return (
    <SliderPrimitive.Root
      ref={ref}
      className={cn(
        'relative h-3 flex w-full touch-none select-none items-center cursor-pointer',
        className,
      )}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
      {...props}
    >
      <SliderPrimitive.Track
        className={clsx(
          'relative h-1 w-full grow overflow-hidden rounded-full select-none',
          variant === 'default' && 'bg-secondary',
          variant === 'secondary' && 'bg-muted-foreground/70',
        )}
        onContextMenu={handleContextMenu}
      >
        <SliderPrimitive.Range
          className={clsx(
            'absolute h-full select-none rounded',
            variant === 'default' && 'bg-primary',
            variant === 'secondary' && 'bg-secondary-foreground',
            glide && 'opacity-0',
          )}
          onContextMenu={handleContextMenu}
        />
        {live && (
          <LiveFill
            duration={live.duration}
            variant={variant}
            hidden={live.seeking}
          />
        )}
      </SliderPrimitive.Track>

      <SliderTooltip
        open={showTooltip && tooltipValue !== undefined}
        variant={variant}
        value={tooltipValue ?? ''}
        align="center"
      >
        <SliderPrimitive.Thumb
          className={clsx(
            'block opacity-0 h-3 w-3 cursor-pointer select-none rounded-full',
            'border-2 ring-offset-background transition-[background-color,opacity]',
            'focus-visible:outline-none focus-visible:ring-transparent',
            'disabled:pointer-events-none disabled:opacity-50 transform-gpu',
            showTooltip && !glide && 'opacity-100',
            variant === 'default' && 'bg-foreground border-foreground',
            variant === 'secondary' &&
              'bg-secondary-foreground border-secondary-foreground',
          )}
          aria-label={name}
          onKeyDown={(e) => e.preventDefault()}
        />
      </SliderTooltip>
      {live && (
        <LiveThumb
          duration={live.duration}
          variant={variant}
          hidden={live.seeking}
          visible={showTooltip}
          thumbClassName="ring-offset-background"
        />
      )}
    </SliderPrimitive.Root>
  )
})
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider }

type SliderTooltipProps = React.ComponentPropsWithoutRef<
  typeof TooltipContent
> & {
  open: boolean
  value: string
  variant: Variant
  position?: number
  minCharacters?: number
  /** The user is dragging: Escape ends that (use-seek.ts), nothing else. */
  dragging?: boolean
}

/**
 * For Radix every open bubble is a layer, and only the topmost layer hears
 * Escape. This one is open as long as the pointer is over the bar, so after a
 * click there Escape never closed the fullscreen player (until 0.7.5). It
 * goes away before the others hear the key. Until the next hover.
 */
function useStepsAsideForEscape(open: boolean, dragging = false) {
  const [aside, setAside] = React.useState(false)
  React.useEffect(() => {
    if (!open) {
      setAside(false)
      return
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dragging) flushSync(() => setAside(true))
    }
    // Radix listens on the document, also in the capture phase: before that.
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open, dragging])
  return aside
}

function SliderTooltip({
  open,
  dragging,
  value,
  variant,
  children,
  position,
  minCharacters,
  ...props
}: SliderTooltipProps) {
  // Follows the cursor: the bubble's left edge goes to the cursor and the
  // bubble is shifted back by half its own width. (Measuring the bubble
  // failed on the first hover, before it existed, so it sat at the start.)
  const alignOffset = position || undefined
  const aside = useStepsAsideForEscape(open, dragging)

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        {!aside && (
          <TooltipContent
            // One small frosted pill for both variants (plain frost, from
            // TooltipContent, like every tooltip).
            className={clsx(
              'rounded-full px-2.5 py-1 text-xs font-medium leading-none tabular-nums',
              variant === 'secondary' && 'text-[13px]',
            )}
            sticky="always"
            hideWhenDetached={true}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            style={{
              cursor: 'default',
              ...(alignOffset !== undefined ? { translate: '-50% 0' } : {}),
            }}
            alignOffset={alignOffset}
            {...props}
          >
            <p
              className="text-center"
              style={
                minCharacters ? { minWidth: `${minCharacters}ch` } : undefined
              }
            >
              {value}
            </p>
          </TooltipContent>
        )}
      </Tooltip>
    </TooltipProvider>
  )
}

type ProgressSliderProps = React.ComponentPropsWithoutRef<
  typeof SliderPrimitive.Root
> & {
  variant?: Variant
  tooltipValue?: string
  tooltipTransformer?: (value: number) => string
  live?: LiveProgress
  /** The handle's name and its value in words (screen readers). */
  thumbLabel?: string
  thumbValueText?: string
}

export function ProgressSlider(props: ProgressSliderProps) {
  const {
    className,
    tooltipValue,
    tooltipTransformer,
    variant = 'default',
    onValueChange,
    onKeyDown,
    thumbLabel,
    thumbValueText,
    live,
    ...rest
  } = props
  const glide = live && !live.seeking

  const sliderRef = React.useRef<HTMLSpanElement | null>(null)
  const frameId = React.useRef<number | null>(null)

  const [showTooltip, setShowTooltip] = React.useState(false)
  const [tooltipComputedValue, setTooltipComputedValue] = React.useState(0)
  const [cursorPosition, setCursorPosition] = React.useState(0)

  const maxValue = props.max ?? 0

  const enableTooltip = React.useMemo(() => {
    const hasAnyTooltipProps =
      tooltipValue !== undefined || tooltipTransformer !== undefined

    return showTooltip && hasAnyTooltipProps
  }, [showTooltip, tooltipTransformer, tooltipValue])

  const formattedTooltipValue = React.useMemo(() => {
    if (typeof tooltipTransformer === 'undefined' && tooltipValue) {
      return tooltipValue
    }

    if (tooltipTransformer) {
      return tooltipTransformer(tooltipComputedValue)
    }

    return ''
  }, [tooltipComputedValue, tooltipTransformer, tooltipValue])

  const updateTooltip = (mouseX: number, width: number) => {
    const rawTime = (mouseX / width) * maxValue
    const time = Math.max(0, Math.round(rawTime))

    const position = Math.max(0, Math.round(mouseX)) + 1
    setCursorPosition(position)
    setTooltipComputedValue(time)

    frameId.current = null
  }

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!sliderRef.current) return

    const sliderRect = sliderRef.current.getBoundingClientRect()
    const mouseX = event.clientX - sliderRect.left
    const sliderWidth = sliderRect.width

    if (!frameId.current) {
      frameId.current = requestAnimationFrame(() =>
        updateTooltip(mouseX, sliderWidth),
      )
    }
  }

  const computeBoundaries = (mouseX: number, mouseY: number) => {
    if (!sliderRef.current) return undefined

    const sliderRect = sliderRef.current.getBoundingClientRect()
    const { right, left, top, bottom } = {
      left: sliderRect.left - 2,
      right: sliderRect.right,
      top: sliderRect.top - 1.5,
      bottom: sliderRect.bottom + 1,
    }

    const xLimits = mouseX >= left && mouseX <= right
    const yLimits = mouseY >= top && mouseY <= bottom
    const isInside = xLimits && yLimits

    return {
      isInside,
      left,
      right,
      top,
      bottom,
      width: sliderRect.width,
    }
  }

  const handleMouseOver = (event: React.MouseEvent<HTMLDivElement>) => {
    const [mouseX, mouseY] = [event.clientX, event.clientY]

    const bounds = computeBoundaries(mouseX, mouseY)
    if (!bounds) return

    const { isInside, left, width } = bounds

    if (isInside) {
      if (!frameId.current) {
        frameId.current = requestAnimationFrame(() =>
          updateTooltip(mouseX - left, width),
        )
      }

      setShowTooltip(true)
    }
  }

  const computeCurrentValuePosition = (value: number) => {
    if (!sliderRef.current) return

    const { width } = sliderRef.current.getBoundingClientRect()

    const percentage = (value / maxValue) * 100
    const mousePosition = (percentage / 100) * width
    const positionWithLimits = Math.max(0, mousePosition) + 1

    setCursorPosition(positionWithLimits)
  }

  const handleValueChange = (value: number) => {
    if (onValueChange) onValueChange([value])
    setTooltipComputedValue(value)
    computeCurrentValuePosition(value)
  }

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
  }

  return (
    <SliderPrimitive.Root
      ref={sliderRef}
      className={cn(
        'cp-progress relative h-3 flex w-full touch-none select-none items-center cursor-pointer data-[disabled]:cursor-default',
        className,
      )}
      onMouseOver={handleMouseOver}
      onMouseOut={() => setShowTooltip(false)}
      onMouseMove={handleMouseMove}
      onValueChange={([value]) => handleValueChange(value)}
      {...rest}
    >
      <SliderTooltip
        open={enableTooltip}
        dragging={live?.seeking}
        variant={variant}
        value={formattedTooltipValue}
        position={cursorPosition}
        // As wide as the longest time of this song: the text doesn't jump.
        minCharacters={tooltipTransformer?.(maxValue).length}
        align="start"
        sideOffset={8}
      >
        <SliderPrimitive.Track
          className={clsx(
            'relative h-1 w-full grow overflow-hidden rounded-full select-none',
            variant === 'default' && 'bg-secondary',
            variant === 'secondary' && 'bg-muted-foreground/70',
          )}
          onContextMenu={handleContextMenu}
        >
          <SliderPrimitive.Range
            className={clsx(
              'absolute h-full select-none transition-[border-radius]',
              variant === 'default' && 'bg-primary',
              variant === 'secondary' && 'bg-secondary-foreground',
              showTooltip ? 'rounded-none' : 'rounded',
              glide && 'opacity-0',
            )}
            onContextMenu={handleContextMenu}
          />
          {live && (
            <LiveFill
              duration={live.duration}
              variant={variant}
              hidden={live.seeking}
              square={showTooltip}
            />
          )}
        </SliderPrimitive.Track>
      </SliderTooltip>

      <SliderPrimitive.Thumb
        className={clsx(
          'block opacity-0 h-3 w-3 cursor-pointer select-none rounded-full',
          'border-2 transition-[background-color,opacity]',
          'focus-visible:outline-none focus-visible:ring-transparent',
          'disabled:pointer-events-none disabled:opacity-50 transform-gpu',
          showTooltip && !glide && 'opacity-100',
          variant === 'default' && 'bg-foreground border-foreground',
          variant === 'secondary' &&
            'bg-secondary-foreground border-secondary-foreground',
        )}
        aria-label={thumbLabel}
        aria-valuetext={thumbValueText}
        // The bar's own keys (use-seek.ts), not Radix's one-second steps.
        onKeyDown={(e) => {
          onKeyDown?.(e as React.KeyboardEvent<HTMLDivElement>)
          e.preventDefault()
        }}
      />
      {live && (
        <LiveThumb
          duration={live.duration}
          variant={variant}
          hidden={live.seeking}
          visible={showTooltip}
        />
      )}
    </SliderPrimitive.Root>
  )
}
