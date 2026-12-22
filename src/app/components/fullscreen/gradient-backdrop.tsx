import { useEffect, useRef } from 'react'
import { useCoverPicture } from '@/app/hooks/use-cover-picture'
import { useReducedMotion } from '@/app/hooks/use-reduced-motion'
import { type RGB, usePaletteStore } from '@/store/palette.store'
import { usePlayerCurrentSong } from '@/store/player.store'
import { blurredCoverCanvas, glareOf, rgb } from '@/utils/coverImage'

/** Width of the canvas the backdrop is drawn into; CSS stretches it. */
const CANVAS_WIDTH = 192
/** Redraws per second. The motion is very slow, so this is plenty. */
const FPS = 30
/** Cross-fade between two covers, in ms. */
const FADE_MS = 1200

/** `cover` null: no picture, the plain colours come back. `look` tells two
 * copies of the same picture apart from two different ones. */
type Layer = {
  cover: HTMLCanvasElement | null
  look: string
  since: number
  /** Black over it, for a very bright cover (coverImage.ts, glareOf). */
  dark: number
}

/** How bright a cover may be here before it is darkened for the text. */
const MOST_LIGHT = 150

/**
 * Slowly turning, pre-blurred copies of the cover with drifting colour
 * fields from its palette (the same look as before).
 *
 * It is drawn into a small canvas that CSS stretches to the window: the
 * picture is all blur anyway, so nothing is lost, and the GPU only scales one
 * small texture per frame. The earlier version rotated five window-sized
 * layers every frame, which kept the GPU busy for as long as the player was
 * open. Still with "Reduce visual effects" or the system "reduce motion".
 */
export function GradientBackdrop() {
  const song = usePlayerCurrentSong()
  const palette = usePaletteStore((s) => s.palette)
  const still = useReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const layers = useRef<Layer[]>([])
  const paletteRef = useRef(palette)
  paletteRef.current = palette
  const redraw = useRef<() => void>(() => undefined)

  // Each new cover becomes a small pre-blurred canvas and fades in. A song of
  // the same album often has its own copy of the same picture: that isn't a
  // change (0.7.5).
  const picture = useCoverPicture(song?.coverArt)
  useEffect(() => {
    const cover = picture ? blurredCoverCanvas(picture, 40, 3) : null
    let look = ''
    try {
      look = cover?.toDataURL() ?? ''
    } catch {
      look = picture?.src ?? ''
    }
    const last = layers.current.at(-1)
    if (last ? last.look === look : !cover) return
    // Keep the previous cover underneath until the new one is opaque.
    layers.current = [
      ...layers.current.slice(-1),
      {
        cover,
        look,
        since: performance.now(),
        dark: glareOf(cover, MOST_LIGHT),
      },
    ]
    redraw.current()
  }, [picture])

  // Repaint at once with new colours (relevant when the motion is off).
  // biome-ignore lint/correctness/useExhaustiveDependencies: palette is read through a ref
  useEffect(() => {
    redraw.current()
  }, [palette])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d', { alpha: false })
    if (!canvas || !ctx) return

    const start = performance.now()

    // Assigning a canvas size clears it even when the size is the same, so
    // only a real change assigns and repaints (0.7.4: every observer call
    // reset and repainted the backing store).
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect()
      if (!width || !height) return false
      const h = Math.max(1, Math.round((CANVAS_WIDTH * height) / width))
      let changed = false
      if (canvas.width !== CANVAS_WIDTH) {
        canvas.width = CANVAS_WIDTH
        changed = true
      }
      if (canvas.height !== h) {
        canvas.height = h
        changed = true
      }
      return changed
    }
    resize()
    const ro = new ResizeObserver(() => {
      if (resize()) draw(performance.now())
    })
    ro.observe(canvas)

    function draw(now: number) {
      if (!canvas || !ctx) return
      if (still && layers.current.length) {
        const latest = layers.current[layers.current.length - 1]
        latest.since = now - FADE_MS
        if (layers.current.length > 1) layers.current = [latest]
      }
      const t = still ? 0 : (now - start) / 1000
      paint(
        ctx,
        canvas.width,
        canvas.height,
        t,
        now,
        layers.current,
        paletteRef.current,
      )
      // Drop covers that are fully hidden under a newer one.
      const list = layers.current
      if (
        list.length > 1 &&
        (still || now - list[list.length - 1].since > FADE_MS)
      ) {
        layers.current = list.slice(-1)
      }
    }
    redraw.current = () => draw(performance.now())

    let frame = 0
    let last = 0
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (now - last < 1000 / FPS - 2) return
      last = now
      draw(now)
    }
    if (still) {
      draw(performance.now())
      // Cover loads, palette changes and resizes request their own draw.
      return () => ro.disconnect()
    }
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
    }
  }, [still])

  return (
    <div
      aria-hidden
      className="absolute inset-0 z-0 overflow-hidden"
      style={{ backgroundColor: rgb(palette[3], 1) }}
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        data-testid="fullscreen-backdrop"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/35 to-black/60" />
    </div>
  )
}

/** Linear 0 → 1 → 0 over `period` seconds. */
function triangle(t: number, period: number) {
  const x = (t / period) % 1
  return x < 0.5 ? x * 2 : 2 - x * 2
}

/** Ease-in-out 0 → 1 → 0, like a CSS `alternate` animation. */
function swing(t: number, period: number) {
  const x = (t / period) % 2
  const p = x < 1 ? x : 2 - x
  return (1 - Math.cos(Math.PI * p)) / 2
}

function paint(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  now: number,
  layers: Layer[],
  palette: RGB[],
) {
  const [a, b, c, d] = palette
  const vmax = Math.max(w, h) / 100

  ctx.globalAlpha = 1
  ctx.fillStyle = rgb(d, 1)
  ctx.fillRect(0, 0, w, h)

  // Two oversized copies of the cover turning in opposite directions.
  let dark = 0
  for (const layer of layers) {
    const fade = Math.min(1, (now - layer.since) / FADE_MS)
    const eased = 1 - (1 - fade) ** 3
    dark += (layer.dark - dark) * eased
    if (!layer.cover) {
      ctx.globalAlpha = eased
      ctx.fillStyle = rgb(d, 1)
      ctx.fillRect(0, 0, w, h)
      continue
    }
    disc(
      ctx,
      layer.cover,
      w,
      h,
      150 * vmax,
      (t / 140) * Math.PI * 2,
      1.05 + 0.15 * triangle(t, 140),
      0.75 * eased,
    )
    disc(
      ctx,
      layer.cover,
      w,
      h,
      150 * vmax,
      -(t / 190) * Math.PI * 2,
      1.3 - 0.15 * triangle(t, 190),
      0.35 * eased,
    )
  }

  // Drifting colour fields.
  ctx.globalAlpha = 0.9
  const s1 = swing(t, 26)
  blob(
    ctx,
    (20 + 18 * s1) * vmax,
    (10 + 12 * s1) * vmax,
    35 * vmax * (1 + 0.15 * s1),
    rgb(a, 0.8),
  )
  const s2 = swing(t, 32)
  blob(
    ctx,
    w - (15 + 22 * s2) * vmax,
    h - (5 + 10 * s2) * vmax,
    35 * vmax * (1 - 0.1 * s2),
    rgb(b, 0.7),
  )
  const s3 = swing(t, 22)
  blob(
    ctx,
    (57.5 - 14 * s3) * vmax,
    (37.5 + 16 * s3) * vmax,
    27.5 * vmax * (1 + 0.2 * s3),
    rgb(c, 0.65),
  )
  if (dark > 0) {
    ctx.globalAlpha = dark
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
  }
  ctx.globalAlpha = 1
}

function disc(
  ctx: CanvasRenderingContext2D,
  cover: HTMLCanvasElement,
  w: number,
  h: number,
  size: number,
  angle: number,
  scale: number,
  alpha: number,
) {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(w / 2, h / 2)
  ctx.rotate(angle)
  ctx.scale(scale, scale)
  ctx.beginPath()
  ctx.arc(0, 0, size / 2, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(cover, -size / 2, -size / 2, size, size)
  ctx.restore()
}

function blob(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, color)
  g.addColorStop(0.62, color.replace(/[\d.]+\)$/, '0)'))
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}
