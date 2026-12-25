import { useEffect, useState } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { palette as colours } from '@/design/tokens'
import { CoverArt } from '@/types/coverArtType'
import { COVER_SIZE } from '@/utils/cover-size'
import { extractPalette, loadCover } from '@/utils/coverImage'
import { liveStyle } from '@/utils/live-style'

type Hero = { color: string }

const lum = (c: number[]) => {
  const [r, g, b] = c.map((x) => {
    const v = x / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * The cover's main colour, darkened just enough for white text on it to keep
 * 4.5:1 (the Play/Pause button is the only tinted control, Apple's rule).
 */
export function heroColor(rgb: number[]) {
  let c = rgb.map((x) => Math.round(x))
  for (let i = 0; i < 40 && 1.05 / (lum(c) + 0.05) < 4.6; i++)
    c = c.map((x) => Math.round(x * 0.93))
  return `rgb(${c[0]} ${c[1]} ${c[2]})`
}

const cache = new Map<string, Hero>()

/** The cover's colour for the page's Play/Pause button. */
export function useHero(id?: string, type: CoverArt = 'album') {
  const key = id ? `${type}:${id}` : ''
  const [hero, setFound] = useState<Hero | null>(() => cache.get(key) ?? null)

  useEffect(() => {
    if (!id) {
      setFound(null)
      return
    }
    const hit = cache.get(key)
    if (hit) {
      setFound(hit)
      return
    }
    let cancelled = false
    loadCover(getSimpleCoverArtUrl(id, type, COVER_SIZE.card))
      .then((img) => {
        if (cancelled) return
        const palette = extractPalette(img)
        const h: Hero = { color: heroColor(palette[0]) }
        if (cache.size > 60) cache.delete(cache.keys().next().value as string)
        cache.set(key, h)
        setFound(h)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [id, type, key])

  return hero
}

const setHero = liveStyle(':root.liquid-glass [data-action="primary"]')

/**
 * Liquid Glass (0.7.0): the page's one tinted button (Play/Pause on album,
 * playlist, artist, genre and Now Playing pages) takes the cover's colour,
 * through --lg-hero. Nothing else on the page is tinted: since
 * follow-up 2 the window colour comes only from the playing song (the
 * header's own "background extension" is gone).
 */
export function useHeroTint(id?: string, type: CoverArt = 'album') {
  const hero = useHero(id, type)
  useEffect(() => {
    if (!hero) return
    setHero('--lg-hero', hero.color)
    setHero('--lg-hero-text', colours.white)
    return () => {
      setHero('--lg-hero', null)
      setHero('--lg-hero-text', null)
    }
  }, [hero])
}

/** The same as a component, for pages that render it conditionally. */
export function LiquidHeroTint({
  id,
  type = 'album',
}: {
  id?: string
  type?: CoverArt
}) {
  useHeroTint(id, type)
  return null
}
