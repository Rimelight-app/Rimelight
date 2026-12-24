import { useEffect, useState } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { COVER_SIZE } from '@/utils/cover-size'
import { loadCover } from '@/utils/coverImage'

/**
 * The backgrounds' fade from one cover to the next (0.7.5; 1200 ms before,
 * most of it a change nobody sees while the whole window is drawn on every
 * frame: half the drawing work of a song change, tools/dev-rig/perf/
 * song-change.mjs). Also in tailwind.config.js, backdrop-in.
 */
export const BACKDROP_FADE_MS = 500

/** How long the last song's picture may stand in for one still loading. */
export const COVER_WAIT_MS = 2500

/**
 * The playing song's small cover for the backgrounds (0.7.5), decoded; null
 * when it has none or it can't be loaded, so the background settles to its
 * own colours instead of keeping another song's picture.
 *
 * Each request belongs to one cover and is let go when that changes: a late
 * answer never replaces a newer song's picture. While a new one loads the
 * last one stays, for COVER_WAIT_MS at most.
 */
export function useCoverPicture(coverArt: string | undefined) {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null)
  // The server and account are part of the address: signing in elsewhere is
  // another picture even if the ids are the same.
  const url = coverArt
    ? getSimpleCoverArtUrl(coverArt, 'song', COVER_SIZE.colours)
    : null

  useEffect(() => {
    if (!url) {
      setPicture(null)
      return
    }
    let current = true
    const waited = window.setTimeout(() => {
      if (current) setPicture(null)
    }, COVER_WAIT_MS)
    const settle = (img: HTMLImageElement | null) => {
      if (!current) return
      window.clearTimeout(waited)
      setPicture(img)
    }
    loadCover(url).then(
      (img) => settle(img),
      () => settle(null),
    )
    return () => {
      current = false
      window.clearTimeout(waited)
    }
  }, [url])
  return picture
}
