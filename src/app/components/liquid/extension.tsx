import { CSSProperties, useEffect, useState } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { cn } from '@/lib/utils'
import { CoverArt } from '@/types/coverArtType'
import { blurredCoverUrl, extractPalette, loadCover } from '@/utils/coverImage'

type Hero = { url: string; color: string; text: string; dim: number }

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

/**
 * How much to darken the extension so white text on it keeps 4.5:1: worked
 * out from the brightest tenth of the cover (a white cover needs a lot, a
 * dark one almost none).
 */
function extensionDim(img: HTMLImageElement) {
  const n = 16
  const canvas = document.createElement('canvas')
  canvas.width = n
  canvas.height = n
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 0.45
  ctx.drawImage(img, 0, 0, n, n)
  const { data } = ctx.getImageData(0, 0, n, n)
  const px: number[][] = []
  for (let i = 0; i < data.length; i += 4)
    px.push([data[i], data[i + 1], data[i + 2]])
  px.sort((a, b) => lum(b) - lum(a))
  const bright = px[Math.floor(px.length * 0.1)]
  for (let a = 0.18; a < 0.9; a += 0.02)
    if (lum(bright.map((v) => v * (1 - a))) <= 0.17) return a
  return 0.9
}

const cache = new Map<string, Hero>()

/** Pre-blurred cover (tiny, stretched by CSS) and its tinted colour. */
export function useHero(id?: string, type: CoverArt = 'album') {
  const key = id ? `${type}:${id}` : ''
  const [hero, setHero] = useState<Hero | null>(() => cache.get(key) ?? null)

  useEffect(() => {
    if (!id) {
      setHero(null)
      return
    }
    const hit = cache.get(key)
    if (hit) {
      setHero(hit)
      return
    }
    let cancelled = false
    loadCover(getSimpleCoverArtUrl(id, type, '300'))
      .then((img) => {
        if (cancelled) return
        const palette = extractPalette(img)
        const h: Hero = {
          url: blurredCoverUrl(img, 48, 3),
          color: heroColor(palette[0]),
          text: '#fff',
          dim: extensionDim(img),
        }
        if (cache.size > 60) cache.delete(cache.keys().next().value as string)
        cache.set(key, h)
        setHero(h)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [id, type, key])

  return hero
}

/**
 * Liquid Glass (0.7.0), Apple's "background extension": behind a page's
 * header (album, playlist, artist, genre, Now Playing), the artwork's colours
 * run out to the top and left window edges, under the floating glass, and
 * fade into the window background below. A still, pre-blurred picture, so it
 * costs nothing while scrolling. It also sets the colour of the page's one
 * tinted button (Play/Pause) through --lg-hero on the page.
 */
export function LiquidExtension({
  id,
  type = 'album',
  className,
  tint = true,
}: {
  id?: string
  type?: CoverArt
  className?: string
  /** Sets the page's Play/Pause colour (not for Home's slides). */
  tint?: boolean
}) {
  const hero = useHero(id, type)

  // The page's Play/Pause button takes the cover's colour.
  useEffect(() => {
    if (!hero || !tint) return
    const root = document.documentElement
    root.style.setProperty('--lg-hero', hero.color)
    return () => {
      root.style.removeProperty('--lg-hero')
    }
  }, [hero, tint])

  return (
    <div
      aria-hidden
      className={cn('lg-extension', hero && 'lg-extension-on', className)}
      style={
        hero
          ? ({
              '--lg-ext': `url(${hero.url})`,
              '--lg-ext-dim': hero.dim.toFixed(2),
            } as CSSProperties)
          : undefined
      }
    />
  )
}
