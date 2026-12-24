import { type SyntheticEvent, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { rowInView } from './use-rows'

/** A cover that has arrived: shown at once where nobody looks, else faded in. */
function arrived({ currentTarget: img }: SyntheticEvent<HTMLImageElement>) {
  img.dataset.cover = rowInView(img) ? 'fade' : 'there'
}

interface CoverProps {
  src?: string
  alt: string
  className?: string
  width?: number
  height?: number
  testId?: string
}

/**
 * A cover in a list. The element is reused with its row, so it hides as soon
 * as it gets another address: a browser goes on showing the old picture until
 * the new one is there.
 */
export function Cover({ src, alt, className, testId, ...size }: CoverProps) {
  const ref = useRef<HTMLImageElement>(null)
  // After the address has changed and before anything is drawn. A picture
  // that comes from memory reports itself later than this, too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: for a new address only
  useLayoutEffect(() => {
    if (ref.current) ref.current.dataset.cover = ''
  }, [src])
  if (!src) return null
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      {...size}
      decoding="async"
      data-testid={testId}
      onLoad={arrived}
      className={cn('cp-cover', className)}
    />
  )
}
