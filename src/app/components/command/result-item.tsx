import { Pause, Play } from 'lucide-react'
import { Cover } from '@/app/components/cover'
import { ImageLoader } from '@/app/components/image-loader'
import { Button } from '@/app/components/ui/button'
import { CoverArt } from '@/types/coverArtType'
import { COVER_SIZE } from '@/utils/cover-size'

interface ResultItemProps {
  coverArt: string
  coverArtType: CoverArt
  title: string
  artist: string
  onClick: () => void
  isPlaying?: boolean
}

export function ResultItem({
  coverArt,
  coverArtType,
  title,
  artist,
  onClick,
  isPlaying = false,
}: ResultItemProps) {
  return (
    <div className="flex w-full justify-between items-center">
      <div className="flex gap-2 w-[420px]">
        <ImageLoader id={coverArt} type={coverArtType} size={COVER_SIZE.row}>
          {(src) => (
            <div className="size-10 shrink-0 overflow-hidden rounded bg-white/5 shadow">
              <Cover
                src={src}
                of={coverArtType}
                width={40}
                height={40}
                className="aspect-square object-cover"
                alt={`${artist} - ${title}`}
              />
            </div>
          )}
        </ImageLoader>
        <div className="flex flex-col justify-center w-full">
          <span className="font-medium text-sm truncate w-[370px]">
            {title}
          </span>
          <span className="text-xs text-muted-foreground">{artist}</span>
        </div>
      </div>
      <div className="flex">
        <Button
          variant="outline"
          size="sm"
          className="w-7 h-7 p-[6px] rounded-full hover:bg-background"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onClick()
          }}
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-foreground" />
          ) : (
            <Play className="w-4 h-4 fill-foreground" />
          )}
        </Button>
      </div>
    </div>
  )
}
