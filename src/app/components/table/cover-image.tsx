import { LazyLoadImage } from 'react-lazy-load-image-component'
import { ImageLoader } from '@/app/components/image-loader'
import { CoverArt } from '@/types/coverArtType'

interface CoverImageProps {
  coverArt: string
  coverArtType: CoverArt
  coverArtSize?: number
  size?: number
  altText: string
}

export function CoverImage({
  coverArt,
  coverArtType,
  coverArtSize = 80,
  size = 40,
  altText,
}: CoverImageProps) {
  // As a style: a class name put together here only works while the same name
  // stands somewhere else in the code (part B took that away, and the rows of
  // albums and playlists became 53 instead of 56 px high).
  return (
    <div
      className="bg-white/5 overflow-hidden rounded-[10px] shadow aspect-square"
      style={{ height: size, minWidth: size, minHeight: size }}
    >
      <ImageLoader id={coverArt} type={coverArtType} size={coverArtSize}>
        {(src) => (
          <LazyLoadImage
            src={src}
            alt={altText}
            effect="opacity"
            width={size}
            height={size}
            decoding="async"
            className="aspect-square object-cover bg-center"
          />
        )}
      </ImageLoader>
    </div>
  )
}
