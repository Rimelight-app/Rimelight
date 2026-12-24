import { ReactNode, useMemo } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { CoverArt } from '@/types/coverArtType'
import { COVER_SIZE, type CoverSize } from '@/utils/cover-size'

interface ImageLoaderProps {
  id?: string
  type: CoverArt
  size?: CoverSize
  children: (src: string | undefined, isLoading: boolean) => ReactNode
}

/**
 * A cover's URL for its children. Cover URLs are stable (Chromium's HTTP
 * cache keeps the images), so the URL is worked out while rendering (0.7.1):
 * until 0.7.0 it was set in an effect, and every cover rendered three times
 * (empty, then the URL) as it scrolled into view.
 */
export function ImageLoader({
  id,
  type,
  size = COVER_SIZE.card,
  children,
}: ImageLoaderProps) {
  const src = useMemo(
    () => (id ? getSimpleCoverArtUrl(id, type, size) : ''),
    [id, type, size],
  )
  return <>{children(src, false)}</>
}
