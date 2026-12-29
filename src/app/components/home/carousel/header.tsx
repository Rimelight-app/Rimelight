import Autoplay from 'embla-carousel-autoplay'
import { useEffect, useState } from 'react'
import { HeaderFallback } from '@/app/components/fallbacks/home-fallbacks'
import { HeaderItem } from '@/app/components/home/carousel/header-item'
import { GlassPiece } from '@/app/components/liquid/glass-piece'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/app/components/ui/carousel'
import { useGetRandomSongs } from '@/app/hooks/use-home'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store/app.store'
import { smoothTurns } from './turn'

export function HomeHeader() {
  const { data: songs, isLoading, isFetching } = useGetRandomSongs()
  const autoScrollEnabled = useAppStore().pages.homeAutoScrollEnabled
  const loopEnabled = useAppStore().pages.homeLoopEnabled
  // Liquid Glass (0.7.0): a full-width hero that runs under the top pieces
  // and the rail; its arrows are small clear-glass circles.
  const liquid = useIsLiquid()
  const [api, setApi] = useState<CarouselApi>()
  useEffect(() => api && smoothTurns(api), [api])

  if (isLoading || isFetching) return <HeaderFallback />
  if (!songs || songs.length === 0) return null

  return (
    <div className={liquid ? 'lg-home-hero' : 'px-8 pt-6'}>
      <Carousel
        className={cn(
          'w-full z-10',
          // The carousel in it cuts its slides; the frame would cut its line.
          liquid ? 'overflow-hidden' : 'glass-panel cp-frame rounded-[24px]',
        )}
        opts={{
          loop: loopEnabled,
        }}
        setApi={setApi}
        plugins={[
          Autoplay({
            delay: 10000,
            active: autoScrollEnabled,
            // In one step; turn.ts slides the picture there.
            jump: true,
          }),
        ]}
        data-testid="header-carousel"
      >
        <CarouselContent className="ml-0 flex">
          {songs.map((song, index) => (
            <CarouselItem
              key={song.id}
              className="pl-0 basis-full maskImage-carousel-item transform-gpu"
              data-testid={`carousel-header-song-${index}`}
            >
              <HeaderItem song={song} />
            </CarouselItem>
          ))}
        </CarouselContent>
        {liquid ? (
          <div className="lg-home-arrows absolute bottom-5 z-20 flex items-center gap-2">
            <GlassPiece
              thickness="thin"
              variant="clear"
              className="size-9 rounded-full"
            >
              <CarouselPrevious
                data-testid="header-carousel-previous"
                className="lg-press relative inset-0 size-9 translate-x-0 translate-y-0 rounded-full border-0 bg-transparent text-white hover:bg-[--lg-fill-hover] focus-visible:ring-2 focus-visible:ring-white/70"
              />
            </GlassPiece>
            <GlassPiece
              thickness="thin"
              variant="clear"
              className="size-9 rounded-full"
            >
              <CarouselNext
                data-testid="header-carousel-next"
                className="lg-press relative inset-0 size-9 translate-x-0 translate-y-0 rounded-full border-0 bg-transparent text-white hover:bg-[--lg-fill-hover] focus-visible:ring-2 focus-visible:ring-white/70"
              />
            </GlassPiece>
          </div>
        ) : (
          <div className="absolute right-5 bottom-5 z-20 flex items-center gap-2">
            <CarouselPrevious
              data-testid="header-carousel-previous"
              className="glass-chip relative inset-0 translate-x-0 translate-y-0 size-8 rounded-full border-white/10 text-white/80 hover:bg-white/[0.14] hover:text-white"
            />
            <CarouselNext
              data-testid="header-carousel-next"
              className="glass-chip relative inset-0 translate-x-0 translate-y-0 size-8 rounded-full border-white/10 text-white/80 hover:bg-white/[0.14] hover:text-white"
            />
          </div>
        )}
      </Carousel>
    </div>
  )
}
