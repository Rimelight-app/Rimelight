import { black } from '@/design/tokens'
import { FALLBACK_PALETTE, type RGB } from '@/store/palette.store'

/** Loads a cover with CORS so pixels can be read. */
export function loadCover(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })
}

/** A tiny, pre-blurred, more saturated copy of the cover on a canvas. */
export function blurredCoverCanvas(
  img: HTMLImageElement,
  size = 48,
  blur = 3,
): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.filter = `blur(${blur}px) saturate(160%)`
  // Draw slightly oversized so the blur has no dark edges.
  const pad = blur * 3
  ctx.drawImage(img, -pad, -pad, size + pad * 2, size + pad * 2)
  return canvas
}

/**
 * How much black a cover's background needs so that text on it can be read
 * (0.7.5): 0 for most covers. Three quarters of the picture must be no
 * brighter than `most` (0 to 255), which keeps white text at 4.5:1 or better
 * under the page's own wash. A white sleeve used to leave it at 2:1.
 */
export function glareOf(canvas: HTMLCanvasElement | null, most: number) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return 0
  try {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const light: number[] = []
    for (let i = 0; i < data.length; i += 4)
      light.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
    light.sort((a, b) => a - b)
    return dimFor(light[Math.floor(light.length * 0.75)], most)
  } catch {
    return 0
  }
}
const dimFor = (light: number, most: number) =>
  light > most ? 1 - most / light : 0

/**
 * Returns a tiny, pre-blurred copy of the cover as a data URL. Stretched to
 * window size by CSS it looks like a heavy blur, but costs almost nothing to
 * paint compared with a live `filter: blur()` on a full-window layer.
 */
export function blurredCoverUrl(
  img: HTMLImageElement,
  { size = 48, blur = 3, most = 255 } = {},
) {
  const canvas = blurredCoverCanvas(img, size, blur)
  const dark = most < 255 ? glareOf(canvas, most) : 0
  const ctx = dark ? canvas?.getContext('2d') : null
  if (canvas && ctx) {
    ctx.filter = 'none'
    ctx.fillStyle = black(dark)
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  return canvas?.toDataURL('image/png') ?? img.src
}

/** Picks up to four distinct, reasonably saturated colours from a cover. */
export function extractPalette(img: HTMLImageElement): RGB[] {
  const size = 32
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return FALLBACK_PALETTE
  ctx.drawImage(img, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)

  const buckets = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >()
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bucket.n++
    bucket.r += r
    bucket.g += g
    bucket.b += b
    buckets.set(key, bucket)
  }

  const scored = [...buckets.values()]
    .map(({ n, r, g, b }) => {
      const c: RGB = [r / n, g / n, b / n]
      const max = Math.max(...c)
      const min = Math.min(...c)
      const sat = max === 0 ? 0 : (max - min) / max
      const light = max / 255
      const score = n * (0.35 + sat) * (light > 0.12 && light < 0.95 ? 1 : 0.3)
      return { c, score }
    })
    .sort((a, b) => b.score - a.score)

  const picked: RGB[] = []
  for (const { c } of scored) {
    const distinct = picked.every(
      (p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 60,
    )
    if (distinct) picked.push(c)
    if (picked.length === 4) break
  }
  while (picked.length < 4) picked.push(FALLBACK_PALETTE[picked.length])
  return picked
}

export const rgb = (c: RGB, a = 1) =>
  `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])} / ${a})`

/** Lifts very dark colours so bars stay visible on the dark backdrop. */
export function brighten(c: RGB, min = 150): RGB {
  const max = Math.max(...c)
  if (max >= min || max === 0) return c
  const k = min / max
  return [
    Math.min(255, c[0] * k),
    Math.min(255, c[1] * k),
    Math.min(255, c[2] * k),
  ]
}
