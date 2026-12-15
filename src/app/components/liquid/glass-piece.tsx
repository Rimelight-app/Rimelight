import {
  ComponentPropsWithoutRef,
  forwardRef,
  useImperativeHandle,
  useRef,
} from 'react'
import { cn } from '@/lib/utils'
import { GlassThickness, GlassVariant } from './lens'
import { glassClass, useGlass } from './use-glass'

type GlassPieceProps = ComponentPropsWithoutRef<'div'> & {
  thickness?: GlassThickness
  variant?: GlassVariant
}

/**
 * One floating piece of Liquid Glass (0.7.0): a div with its own lens and the
 * glass material. Only rendered by Liquid Glass layouts.
 */
export const GlassPiece = forwardRef<HTMLDivElement, GlassPieceProps>(
  ({ thickness = 'bar', variant = 'regular', className, ...props }, ref) => {
    const inner = useRef<HTMLDivElement>(null)
    useImperativeHandle(ref, () => inner.current as HTMLDivElement)
    const mode = useGlass(inner, { thickness, variant })
    return (
      <div
        ref={inner}
        className={cn(
          'relative',
          glassClass(mode, thickness, variant),
          className,
        )}
        {...props}
      />
    )
  },
)
GlassPiece.displayName = 'GlassPiece'
