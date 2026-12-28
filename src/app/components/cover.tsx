import {
  type ImgHTMLAttributes,
  type SyntheticEvent,
  useLayoutEffect,
  useRef,
} from 'react'
import noCover from '@/assets/no-cover.svg'
import noCoverArtist from '@/assets/no-cover-artist.svg'
import { cn } from '@/lib/utils'
import type { CoverArt } from '@/types/coverArtType'
import { flyingPast, whenCalm } from '@/utils/scroll-top'
import { rowInView } from './list/use-rows'

/**
 * The covers shown last stay loaded (0.8.0), so a page that is opened again
 * has them at once. Without a hold they were loaded and unpacked again each
 * time, next to the old copies. About six screens of cards; the server's files
 * are 20 kB each, and Chromium drops the unpacked ones by itself.
 */
const KEPT = 240
const kept = new Map<string, HTMLImageElement>()
function keep(src: string) {
  const img = kept.get(src) ?? new Image()
  // To the end: the one that wasn't shown for the longest goes first.
  kept.delete(src)
  kept.set(src, img)
  if (!img.src) img.src = src
  if (kept.size > KEPT) kept.delete(kept.keys().next().value as string)
}

/** A cover that has arrived: shown at once where nobody looks, else faded in. */
function arrived({ currentTarget: img }: SyntheticEvent<HTMLImageElement>) {
  img.dataset.cover = rowInView(img) ? 'fade' : 'there'
  // One with other rules (crossOrigin) is another picture to the browser.
  if (!img.crossOrigin) keep(img.src)
}

/** Who waits to come into view, or within 100 pixels of it. */
const waiting = new WeakMap<Element, () => void>()
let near: IntersectionObserver | undefined
function whenNear(img: Element, load: () => void) {
  near ??= new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        near?.unobserve(target)
        waiting.get(target)?.()
      }
    },
    // The second one is for a carousel's own edges.
    { rootMargin: '100px', scrollMargin: '100px' } as IntersectionObserverInit,
  )
  waiting.set(img, load)
  near.observe(img)
  return () => {
    waiting.delete(img)
    near?.unobserve(img)
  }
}

interface CoverProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'onLoad' | 'decoding'> {
  src?: string
  alt: string
  /** Loads when it comes into view. For cards beside or below what is seen. */
  lazy?: boolean
  /** Whose picture it is: the icon that stands there when there is none. */
  of?: CoverArt
}

/** Where the server knows of no picture: an icon, not an empty box. */
export function NoCover({
  of,
  className,
}: {
  of?: CoverArt
  className?: string
}) {
  return (
    <span
      aria-hidden
      data-testid="no-cover"
      className={cn('block size-full bg-cover bg-center', className)}
      style={{
        backgroundImage: `url("${of === 'artist' ? noCoverArtist : noCover}")`,
      }}
    />
  )
}

/**
 * A cover that fades in when it is there. In a list the element is reused with
 * its row, so it hides as soon as it gets another address: a browser goes on
 * showing the old picture until the new one is there.
 */
export function Cover({ src, alt, className, lazy, of, ...props }: CoverProps) {
  const ref = useRef<HTMLImageElement>(null)
  // After the address has changed and before anything is drawn. A picture
  // that comes from memory reports itself later than this, too.
  useLayoutEffect(() => {
    const img = ref.current
    if (!img || !src) return
    // One that is held in memory (below, `keep`) is there without a wait.
    img.dataset.cover = img.complete && img.naturalWidth ? 'there' : ''
    if (img.dataset.cover) return
    const load = () => {
      img.src = src
    }
    if (img.closest('[data-row-index]')) {
      // In a list that rushes past, a cover is gone before it could be seen:
      // the server isn't asked for it, and it takes no memory.
      if (!flyingPast()) return
      img.removeAttribute('src')
      return whenCalm(load)
    }
    if (!lazy) return
    img.removeAttribute('src')
    return whenNear(img, load)
  }, [src, lazy])
  if (!src) return <NoCover of={of} />
  return (
    <img
      {...props}
      alt={alt}
      ref={ref}
      src={src}
      decoding="async"
      onLoad={arrived}
      className={cn('cp-cover', className)}
    />
  )
}
