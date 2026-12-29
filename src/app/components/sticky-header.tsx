import clsx from 'clsx'
import { ComponentPropsWithoutRef, useLayoutEffect, useRef } from 'react'
import { Cover, NoCover } from '@/app/components/cover'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import i18n from '@/i18n'
import { cn } from '@/lib/utils'
import { CoverArt } from '@/types/coverArtType'
import { COVER_SIZE } from '@/utils/cover-size'
import {
  getImageHeaderContainer,
  getMainScrollContentElement,
  getMainScrollElement,
} from '@/utils/scrollPageToTop'
import { Actions } from './actions'
import { ImageLoader } from './image-loader'

type StickyHeaderProps = ComponentPropsWithoutRef<'div'> & {
  contentClassName?: string
}

/** The bar's opacity at a scroll position: 0 up to 30 px, 1 from 300 px. */
function stickyHeaderFade(scrollTop: number) {
  return Math.min(1, Math.max(0, (scrollTop - 30) / 270))
}

export function StickyHeader({
  children,
  className,
  style,
  contentClassName,
  ...props
}: StickyHeaderProps) {
  const liquid = useIsLiquid()
  const barRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  // 0.7.4: the fade follows the scroll without React. The page heights are
  // read when they change (ResizeObserver), not on every scroll event, and
  // the two opacities are written to their nodes only when they change.
  // Before, each scroll event read three heights and set two React states.
  useLayoutEffect(() => {
    if (liquid) return
    const scrollContainer = getMainScrollElement()
    const contentContainer = getMainScrollContentElement()
    const imageHeaderContainer = getImageHeaderContainer()
    const bar = barRef.current
    const content = contentRef.current

    if (
      !scrollContainer ||
      !contentContainer ||
      !imageHeaderContainer ||
      !bar ||
      !content
    )
      return

    let scrollable = false
    let shown = -1
    let shownContent = -1
    const measure = () => {
      const pageScrollableSize =
        contentContainer.offsetHeight - imageHeaderContainer.offsetHeight
      scrollable = pageScrollableSize > scrollContainer.offsetHeight
    }
    const apply = () => {
      const opacity = scrollable
        ? stickyHeaderFade(scrollContainer.scrollTop)
        : 0
      // The bar's content follows over the second half of the fade.
      const contentOpacity = Math.max(0, opacity * 2 - 1)
      if (opacity !== shown) {
        shown = opacity
        bar.style.opacity = String(opacity)
        bar.style.pointerEvents = opacity === 0 ? 'none' : ''
        // Not there for the keyboard and screen readers while it can't be seen.
        bar.inert = opacity === 0
      }
      if (contentOpacity !== shownContent) {
        shownContent = contentOpacity
        content.style.opacity = String(contentOpacity)
      }
    }

    scrollContainer.addEventListener('scroll', apply, { passive: true })

    const resizeObserver = new ResizeObserver(() => {
      measure()
      apply()
    })
    resizeObserver.observe(scrollContainer)
    resizeObserver.observe(imageHeaderContainer)
    resizeObserver.observe(contentContainer)

    measure()
    apply()

    return () => {
      scrollContainer.removeEventListener('scroll', apply)
      resizeObserver.disconnect()
    }
  }, [liquid])

  // Liquid Glass (0.7.0): no floating title bar under the top glass pieces
  // (it collided with them). The page's own title scrolls away with it.
  if (liquid) return null

  return (
    <div className="sticky top-0 z-10 h-0 w-full">
      <div
        className={cn(
          'absolute top-0 left-0 w-full px-6 pt-3',
          'transition-opacity',
          className,
        )}
        ref={barRef}
        data-page-bar=""
        // Starts hidden; the effect above writes the fade from then on.
        style={{ ...style, opacity: 0, pointerEvents: 'none' }}
        inert
        {...props}
      >
        <div className="glass-panel cp-frame glass-blur rounded-[20px] h-[64px]">
          <div
            className={cn(
              'flex items-center gap-4 w-full h-full px-4 transition-opacity duration-150 ease-out',
              contentClassName,
            )}
            ref={contentRef}
            style={{ opacity: 0 }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

type StickyHeaderButtonProps = ComponentPropsWithoutRef<
  typeof Actions.Button
> & {
  isPlaying: boolean
}

export function StickyHeaderButton({
  isPlaying,
  onClick,
}: StickyHeaderButtonProps) {
  return (
    <Actions.Button
      buttonStyle="primary"
      aria-label={i18n.t(`rimelight.names.${isPlaying ? 'pause' : 'play'}`)}
      onClick={onClick}
      className="w-10 h-10 min-w-10 min-h-10 shrink-0 p-3 m-0"
    >
      {isPlaying ? <Actions.PauseIcon /> : <Actions.PlayIcon />}
    </Actions.Button>
  )
}

type StickyHeaderContentProps = ComponentPropsWithoutRef<'div'>

export function StickyHeaderContent({
  className,
  children,
  ...props
}: StickyHeaderContentProps) {
  return (
    <div className={cn('flex items-center gap-2', className)} {...props}>
      {children}
    </div>
  )
}

type StickyHeaderImageProps = ComponentPropsWithoutRef<'img'> & {
  id: string
  type: CoverArt
  alt: string
}

export function StickyHeaderImage({
  id,
  type,
  ...props
}: StickyHeaderImageProps) {
  return (
    <ImageLoader id={id} type={type} size={COVER_SIZE.row}>
      {(src) => (
        <div className="w-10 h-10 min-w-10 min-h-10 shrink-0 bg-white/5 rounded-[10px] overflow-hidden shadow-md">
          {src ? (
            <Cover
              {...props}
              src={src}
              crossOrigin="anonymous"
              // A server without CORS: the picture is still a picture.
              onError={(e) => {
                e.currentTarget.crossOrigin = null
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <NoCover of={type} />
          )}
        </div>
      )}
    </ImageLoader>
  )
}

type StickyHeaderTextsProps = {
  title: string
  subtitle?: string
}

export function StickyHeaderTexts({ title, subtitle }: StickyHeaderTextsProps) {
  return (
    <div className="flex flex-col justify-center overflow-hidden">
      <span
        className={clsx(
          'font-semibold truncate',
          subtitle ? 'text-sm' : 'text-2xl mt-0.5',
        )}
      >
        {title}
      </span>
      {subtitle && (
        <span className="text-xs text-foreground opacity-80 truncate">
          {subtitle}
        </span>
      )}
    </div>
  )
}
