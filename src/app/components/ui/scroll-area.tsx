import * as React from 'react'

import { cn } from '@/lib/utils'

export const scrollAreaViewportSelector = '[data-radix-scroll-area-viewport]'

type ScrollAreaProps = React.ComponentPropsWithoutRef<'div'> & {
  /** 'hover': the bar shows while the pointer is over the list. */
  type?: 'hover' | 'always'
  scrollBarClassName?: string
  thumbClassName?: string
}

/** The bar stays this long after the pointer has left. */
const HIDE_MS = 600

/**
 * A list that scrolls, with our own scrollbar. Put it into no frame that has
 * round corners *and* cuts off its content (`rounded-… overflow-hidden`):
 * Chromium then asks the page where the pointer is before every scroll,
 * instead of moving the list by itself. A round frame without the cut is fine.
 * e2e-scroll-layers.mjs checks every place; more in docs/performance.md,
 * "Scrolling".
 */
const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  (
    {
      type = 'hover',
      className,
      scrollBarClassName,
      thumbClassName,
      children,
      style,
      ...rest
    },
    ref,
  ) => {
    const root = React.useRef<HTMLDivElement>(null)
    const viewport = React.useRef<HTMLDivElement>(null)
    const [wanted, setWanted] = React.useState(type === 'always')
    const [overflows, setOverflows] = React.useState(false)
    React.useImperativeHandle(ref, () => root.current as HTMLDivElement, [])

    React.useEffect(() => {
      const el = root.current
      if (type === 'always' || !el) return
      let timer = 0
      const enter = () => {
        window.clearTimeout(timer)
        setWanted(true)
      }
      const leave = () => {
        timer = window.setTimeout(() => setWanted(false), HIDE_MS)
      }
      el.addEventListener('pointerenter', enter)
      el.addEventListener('pointerleave', leave)
      return () => {
        window.clearTimeout(timer)
        el.removeEventListener('pointerenter', enter)
        el.removeEventListener('pointerleave', leave)
      }
    }, [type])

    return (
      <div
        ref={root}
        className={cn('cp-scroll relative overflow-hidden', className)}
        // As it was with Radix: this one wins over a class of the caller.
        style={{ position: 'relative', ...style }}
        {...rest}
      >
        <div
          ref={viewport}
          // The name the pages, the styles and the checks look for.
          data-radix-scroll-area-viewport=""
          id="scroll-viewport"
          className="h-full w-full rounded-[inherit]"
          style={{ overflowX: 'hidden', overflowY: 'scroll' }}
        >
          <div className="min-w-full">{children}</div>
        </div>
        <ScrollBar
          viewport={viewport}
          shown={wanted && overflows}
          setOverflows={setOverflows}
          className={scrollBarClassName}
          thumbClassName={thumbClassName}
        />
      </div>
    )
  },
)
ScrollArea.displayName = 'ScrollArea'

/** The bar's padding above and below the thumb. */
const PAD = 1
/** A thumb is never shorter. */
const MIN_THUMB = 18

interface ScrollBarProps {
  viewport: React.RefObject<HTMLDivElement | null>
  shown: boolean
  setOverflows: (overflows: boolean) => void
  className?: string
  thumbClassName?: string
}

/**
 * The compositor moves the thumb together with the list (index.css,
 * "cp-thumb": an animation that runs with the scroll position), so it costs
 * no work per step and can't lag behind. JavaScript only sets its length and
 * its way, when the list or its content changes size.
 */
function ScrollBar({
  viewport,
  shown,
  setOverflows,
  className,
  thumbClassName,
}: ScrollBarProps) {
  const bar = React.useRef<HTMLDivElement>(null)
  const thumb = React.useRef<HTMLDivElement>(null)
  const sizes = React.useRef({ most: 0, thumb: 0, way: 0 })

  React.useLayoutEffect(() => {
    const el = viewport.current
    if (!el?.firstElementChild) return
    const measure = () => {
      const content = el.scrollHeight
      const view = el.offsetHeight
      setOverflows(view < content)
      const track = bar.current
      if (!shown || !track || !view || !content) return
      const room = track.clientHeight - 2 * PAD
      const length = Math.max((room * view) / content, MIN_THUMB)
      const way = Math.max(0, room - length)
      sizes.current = { most: content - view, thumb: length, way }
      track.style.setProperty('--cp-thumb', `${length}px`)
      track.style.setProperty('--cp-thumb-way', `${way}px`)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [viewport, shown, setOverflows])

  // Its own wheel: the bar lies beside the list, not in it. Only here, so no
  // other scroll has to ask the page first.
  React.useEffect(() => {
    const track = bar.current
    if (!shown || !track) return
    const wheel = (e: WheelEvent) => {
      const el = viewport.current
      if (!el) return
      const to = el.scrollTop + e.deltaY
      el.scrollTop = to
      if (to > 0 && to < sizes.current.most) e.preventDefault()
    }
    track.addEventListener('wheel', wheel, { passive: false })
    return () => track.removeEventListener('wheel', wheel)
  }, [viewport, shown])

  /** Where on the thumb it was taken; the middle after a press beside it. */
  const grip = React.useRef(0)
  const top = React.useRef<number | null>(null)
  const drag = (y: number) => {
    const el = viewport.current
    if (!el || top.current === null) return
    const { most, way } = sizes.current
    const at = (y - top.current - PAD - grip.current) / (way || 1)
    el.scrollTop = at * most
  }

  return (
    <div
      ref={bar}
      data-orientation="vertical"
      data-state={shown ? 'visible' : 'hidden'}
      // It stays in the document: where a list ends counts in many rules of
      // the styles, and all of it was styled again whenever the bar came or
      // went, with every move of the pointer onto the page and off it.
      style={shown ? undefined : { display: 'none' }}
      className={cn(
        'absolute right-0 top-0 bottom-0 flex touch-none select-none transition-colors z-30',
        'h-full w-2.5 border-l border-l-transparent p-[1px]',
        className,
      )}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const target = e.target as HTMLElement
        target.setPointerCapture(e.pointerId)
        document.body.style.webkitUserSelect = 'none'
        top.current = e.currentTarget.getBoundingClientRect().top
        grip.current =
          target === thumb.current
            ? e.clientY - target.getBoundingClientRect().top
            : sizes.current.thumb / 2
        drag(e.clientY)
      }}
      onPointerMove={(e) => drag(e.clientY)}
      onPointerUp={(e) => {
        const target = e.target as HTMLElement
        if (target.hasPointerCapture(e.pointerId))
          target.releasePointerCapture(e.pointerId)
        document.body.style.webkitUserSelect = ''
        top.current = null
      }}
    >
      <div
        ref={thumb}
        className={cn(
          'cp-thumb relative flex-1 rounded-full bg-accent transition-colors',
          thumbClassName,
        )}
      />
    </div>
  )
}

export { ScrollArea }
