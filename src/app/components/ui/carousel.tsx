import useEmblaCarousel, {
  type UseEmblaCarouselType,
} from 'embla-carousel-react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import * as React from 'react'
import { followPage } from '@/app/components/glass/page-glide'
import { runningGlide } from '@/app/components/glass/running-glide'
import { TURN } from '@/app/components/home/carousel/turn'

import { Button } from '@/app/components/ui/button'
import { cn } from '@/lib/utils'

type CarouselApi = UseEmblaCarouselType[1]
type EmblaApi = NonNullable<CarouselApi>
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>
type CarouselOptions = UseCarouselParameters[0]
type CarouselPlugin = UseCarouselParameters[1]

type CarouselProps = {
  opts?: CarouselOptions
  plugins?: CarouselPlugin
  orientation?: 'horizontal' | 'vertical'
  setApi?: (api: CarouselApi) => void
}

type CarouselContextProps = {
  carouselRef: ReturnType<typeof useEmblaCarousel>[0]
  api: ReturnType<typeof useEmblaCarousel>[1]
  scrollPrev: () => void
  scrollNext: () => void
  canScrollPrev: boolean
  canScrollNext: boolean
} & CarouselProps

const CarouselContext = React.createContext<CarouselContextProps | null>(null)

function useCarousel() {
  const context = React.useContext(CarouselContext)

  if (!context) {
    throw new Error('useCarousel must be used within a <Carousel />')
  }

  return context
}

const Carousel = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & CarouselProps
>(
  (
    {
      orientation = 'horizontal',
      opts,
      setApi,
      plugins,
      className,
      children,
      ...props
    },
    ref,
  ) => {
    const resizeTimer = React.useRef<number | undefined>(undefined)
    // Last size seen of each element Embla watches (its viewport and slides).
    const seenSizes = React.useRef(new WeakMap<Element, number>())
    React.useEffect(() => () => window.clearTimeout(resizeTimer.current), [])

    /** Measures once, when the page has been still for a while. */
    const remeasure = React.useCallback((emblaApi: EmblaApi) => {
      window.clearTimeout(resizeTimer.current)
      resizeTimer.current = window.setTimeout(() => {
        // The right-hand panel is still on its way: the page isn't at rest.
        if (runningGlide().length) {
          remeasure(emblaApi)
          return
        }
        resizeTimer.current = undefined
        emblaApi.reInit()
      }, 150)
    }, [])

    /**
     * The carousel has another width than `was`: its position is held as a
     * share of its track's width, so it looks the same until it is measured
     * again. True: that isn't possible, it has to be now.
     */
    const keepPlace = React.useCallback((emblaApi: EmblaApi, was: number) => {
      // Autoplay waits until the carousel is measured again (the re-measure
      // starts it again); a turn in between would jump.
      const autoplay = (
        emblaApi.plugins() as {
          autoplay?: { isPlaying: () => boolean; stop: () => void }
        }
      ).autoplay
      if (autoplay?.isPlaying()) autoplay.stop()
      const track = emblaApi.containerNode()
      // A turn of the timer is on its way (home/carousel/turn.ts).
      if (track.getAnimations().some((a) => a.id === TURN)) return true
      if (
        emblaApi.selectedScrollSnap() === 0 &&
        emblaApi.scrollProgress() <= 0.001
      )
        return false
      if (track.style.transform.includes('%')) return false
      const engine = emblaApi.internalEngine()
      // A running scroll writes the position every frame.
      const moving = !engine.scrollBody.settled()
      // Looped slides are moved one by one in pixels.
      const shifted = emblaApi
        .slideNodes()
        .some(
          (node) =>
            node.style.transform !== '' &&
            new DOMMatrixReadOnly(node.style.transform).m41 !== 0,
        )
      if (moving || shifted || !was || engine.options.axis !== 'x') return true
      const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41
      track.style.transform = `translate3d(${(x / was) * 100}%,0px,0px)`
      return false
    }, [])

    // Width of the slide track when Embla last measured it.
    const measuredWidth = React.useRef(0)
    const [carouselRef, api] = useEmblaCarousel(
      {
        // Embla re-measures every slide on every resize step, so while the
        // window was dragged it ran each frame for every carousel on Home.
        // Instead it measures once when the resizing stops (0.6.8). Meanwhile
        // the slides size themselves in CSS: they are a share of the track's
        // width, and so is the place of a scrolled carousel.
        watchResize: (emblaApi, entries) => {
          // Embla's observer also reports every element once when it starts
          // watching (after each re-measure too): not a resize.
          let changed = false
          for (const entry of entries) {
            const size =
              entry.contentRect.width + entry.contentRect.height * 1e-4
            if (seenSizes.current.get(entry.target) !== size) {
              if (seenSizes.current.has(entry.target)) changed = true
              seenSizes.current.set(entry.target, size)
            }
          }
          if (!changed) return false
          if (
            resizeTimer.current === undefined &&
            keepPlace(emblaApi, measuredWidth.current)
          )
            return true
          remeasure(emblaApi)
          return false
        },
        ...opts,
        axis: orientation === 'horizontal' ? 'x' : 'y',
      },
      plugins,
    )
    // The page's width jumps beside the right-hand panel (page-glide.ts).
    React.useEffect(() => {
      if (!api) return
      const width = () => api.containerNode().offsetWidth
      let was = 0
      return followPage({
        before: () => {
          was = width()
        },
        after: () => {
          if (width() === was) return
          if (keepPlace(api, was)) api.reInit()
          else remeasure(api)
        },
      })
    }, [api, keepPlace, remeasure])
    const [canScrollPrev, setCanScrollPrev] = React.useState(false)
    const [canScrollNext, setCanScrollNext] = React.useState(false)

    const onSelect = React.useCallback((api: CarouselApi) => {
      if (!api) {
        return
      }

      setCanScrollPrev(api.canScrollPrev())
      setCanScrollNext(api.canScrollNext())
    }, [])

    const scrollPrev = React.useCallback(() => {
      api?.scrollPrev()
    }, [api])

    const scrollNext = React.useCallback(() => {
      api?.scrollNext()
    }, [api])

    const handleKeyDown = React.useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          scrollPrev()
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          scrollNext()
        }
      },
      [scrollPrev, scrollNext],
    )

    React.useEffect(() => {
      if (!api || !setApi) {
        return
      }

      setApi(api)
    }, [api, setApi])

    React.useEffect(() => {
      if (!api) {
        return
      }

      onSelect(api)
      api.on('reInit', onSelect)
      api.on('select', onSelect)

      const measure = () => {
        measuredWidth.current = api
          .containerNode()
          .getBoundingClientRect().width
      }
      measure()
      api.on('reInit', measure)

      return () => {
        api?.off('select', onSelect)
        api?.off('reInit', measure)
      }
    }, [api, onSelect])

    return (
      <CarouselContext.Provider
        value={{
          carouselRef,
          api,
          opts,
          orientation:
            orientation || (opts?.axis === 'y' ? 'vertical' : 'horizontal'),
          scrollPrev,
          scrollNext,
          canScrollPrev,
          canScrollNext,
        }}
      >
        <div
          ref={ref}
          onKeyDownCapture={handleKeyDown}
          className={cn('relative', className)}
          role="region"
          aria-roledescription="carousel"
          {...props}
        >
          {children}
        </div>
      </CarouselContext.Provider>
    )
  },
)
Carousel.displayName = 'Carousel'

const CarouselContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const { carouselRef, orientation } = useCarousel()

  return (
    <div
      ref={carouselRef}
      className="cp-carousel-view overflow-hidden"
      style={props.style}
    >
      <div
        ref={ref}
        className={cn(
          'flex',
          orientation === 'horizontal' ? '-ml-4' : '-mt-4 flex-col',
          className,
        )}
        {...props}
      />
    </div>
  )
})
CarouselContent.displayName = 'CarouselContent'

const CarouselItem = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const { orientation } = useCarousel()

  return (
    <div
      ref={ref}
      role="group"
      aria-roledescription="slide"
      className={cn(
        'min-w-0 shrink-0 grow-0 basis-full',
        orientation === 'horizontal' ? 'pl-4' : 'pt-4',
        className,
      )}
      {...props}
    />
  )
})
CarouselItem.displayName = 'CarouselItem'

const CarouselPrevious = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<typeof Button>
>(({ className, variant = 'outline', size = 'icon', ...props }, ref) => {
  const { orientation, scrollPrev, canScrollPrev } = useCarousel()

  return (
    <Button
      ref={ref}
      variant={variant}
      size={size}
      className={cn(
        'absolute  h-8 w-8 rounded-md',
        orientation === 'horizontal'
          ? '-left-12 top-1/2 -translate-y-1/2'
          : '-top-12 left-1/2 -translate-x-1/2 rotate-90',
        className,
      )}
      disabled={!canScrollPrev}
      onClick={scrollPrev}
      {...props}
    >
      <ChevronLeft className="h-4 w-4" />
      <span className="sr-only">Previous slide</span>
    </Button>
  )
})
CarouselPrevious.displayName = 'CarouselPrevious'

const CarouselNext = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<typeof Button>
>(({ className, variant = 'outline', size = 'icon', ...props }, ref) => {
  const { orientation, scrollNext, canScrollNext } = useCarousel()

  return (
    <Button
      ref={ref}
      variant={variant}
      size={size}
      className={cn(
        'absolute h-8 w-8 rounded-md',
        orientation === 'horizontal'
          ? '-right-12 top-1/2 -translate-y-1/2'
          : '-bottom-12 left-1/2 -translate-x-1/2 rotate-90',
        className,
      )}
      disabled={!canScrollNext}
      onClick={scrollNext}
      {...props}
    >
      <ChevronRight className="h-4 w-4" />
      <span className="sr-only">Next slide</span>
    </Button>
  )
})
CarouselNext.displayName = 'CarouselNext'

export {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
}
