/**
 * Liquid Glass lens (0.7.0): an SVG filter per glass piece that bends what is
 * behind it like a thick, rounded piece of glass — strongest at the rim, flat
 * in the middle — with red, green and blue bent by slightly different amounts
 * so a thin rainbow fringe shows at the rim and nowhere in the middle.
 *
 * Used through `backdrop-filter: url(#id)` (Chromium). The displacement map
 * matches the piece's size and corner radius, so it is made once per size
 * (cached and shared between pieces of the same size) and rebuilt only when
 * the size changes.
 */

export type GlassThickness = 'thin' | 'bar' | 'thick'
export type GlassVariant = 'regular' | 'clear'

interface LensSpec {
  /** Width of the bending zone along the rim (px). */
  bezel: number
  /** How far content at the very rim is pulled from (px). */
  strength: number
  /** Blur before bending (px, standard deviation). */
  blur: number
  /** Rainbow split: red bends this much more, blue this much less. */
  split: number
  saturate: number
  /** Dims what is behind (1 = not at all). Clear glass keeps the page sharp,
   * so it darkens it instead, for 4.5:1 text over bright covers. */
  dim?: number
}

// Starting values from Hristo's prototype (bend zone 14–26 px, strength
// 26–62 px, split ±10–12 %, blur 1–2 px on bars, ~8 px on panels), tuned by
// eye: a little more blur on pieces that carry text, so what passes under
// them doesn't compete with their labels.
const SPECS: Record<GlassThickness, Record<GlassVariant, LensSpec>> = {
  thin: {
    regular: { bezel: 14, strength: 28, blur: 2.4, split: 0.1, saturate: 1.5 },
    clear: { bezel: 14, strength: 26, blur: 0, split: 0.1, saturate: 1.2 },
  },
  bar: {
    regular: { bezel: 18, strength: 44, blur: 3.5, split: 0.11, saturate: 1.6 },
    clear: {
      bezel: 18,
      strength: 36,
      blur: 0,
      split: 0.11,
      saturate: 1.25,
      dim: 0.62,
    },
  },
  thick: {
    regular: { bezel: 26, strength: 62, blur: 8, split: 0.12, saturate: 1.7 },
    clear: {
      bezel: 24,
      strength: 52,
      blur: 0.6,
      split: 0.12,
      saturate: 1.3,
      dim: 0.58,
    },
  },
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const maps = new Map<string, string>()
let defs: SVGDefsElement | null = null
let seq = 0

function defsElement(): SVGDefsElement {
  if (defs?.isConnected) return defs
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.style.position = 'absolute'
  svg.style.pointerEvents = 'none'
  svg.id = 'lg-lenses'
  defs = document.createElementNS(SVG_NS, 'defs')
  svg.appendChild(defs)
  document.body.appendChild(svg)
  return defs
}

/**
 * Displacement map for a rounded rectangle: red = x, green = y, 128 = no
 * shift. Inside the rim zone each pixel points inward along the edge normal,
 * by an amount that falls off from the rim to the flat middle (a convex,
 * squircle-like glass edge). Made at CSS-pixel size; the filter scales it.
 */
function displacementMap(w: number, h: number, r: number, bezel: number) {
  const key = `${w}x${h}r${r}b${bezel}`
  const cached = maps.get(key)
  if (cached) return cached

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const img = ctx.createImageData(w, h)
  const data = img.data
  const hx = w / 2
  const hy = h / 2
  const ix = hx - r
  const iy = hy - r
  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - hy
    const ay = Math.abs(py)
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hx
      const ax = Math.abs(px)
      // Signed distance to the rounded rectangle and its outward normal.
      const qx = ax - ix
      const qy = ay - iy
      let dist: number
      let nx: number
      let ny: number
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy)
        dist = r - len
        nx = qx / (len || 1)
        ny = qy / (len || 1)
      } else if (qx > qy) {
        dist = r - qx
        nx = 1
        ny = 0
      } else {
        dist = r - qy
        nx = 0
        ny = 1
      }
      nx *= Math.sign(px) || 1
      ny *= Math.sign(py) || 1
      let mx = 0
      let my = 0
      if (dist >= 0 && dist < bezel) {
        const t = dist / bezel
        // Steep at the rim, zero where the flat middle starts.
        const mag = (1 - t) ** 2.2
        mx = -nx * mag
        my = -ny * mag
      }
      const i = (y * w + x) * 4
      data[i] = Math.round(128 + 127 * mx)
      data[i + 1] = Math.round(128 + 127 * my)
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const url = canvas.toDataURL('image/png')
  // A handful of sizes at a time (window resizes add new ones).
  if (maps.size > 48) maps.delete(maps.keys().next().value as string)
  maps.set(key, url)
  return url
}

function el<K extends string>(name: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS(SVG_NS, name)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

const CHANNEL = {
  r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
}

export interface Lens {
  id: string
  /** Makes (or remakes) the filter for this size; cheap when it didn't change. */
  update: (w: number, h: number, radius: number) => boolean
  /** 0..1: how much the glass bends (appear / disappear). */
  setAmount: (amount: number) => void
  remove: () => void
}

export function createLens(
  thickness: GlassThickness,
  variant: GlassVariant,
): Lens {
  const spec = SPECS[thickness][variant]
  const id = `lg-lens-${++seq}`
  const filter = el('filter', {
    id,
    x: 0,
    y: 0,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  })
  const blur = el('feGaussianBlur', {
    in: 'SourceGraphic',
    stdDeviation: spec.blur,
    result: 'blurred',
  })
  const image = el('feImage', {
    x: 0,
    y: 0,
    preserveAspectRatio: 'none',
    result: 'map',
  })
  const displace = (k: number, result: string) =>
    el('feDisplacementMap', {
      in: 'blurred',
      in2: 'map',
      scale: 2 * spec.strength * k,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result,
    })
  const dR = displace(1 + spec.split, 'dr')
  const dG = displace(1, 'dg')
  const dB = displace(1 - spec.split, 'db')
  const pick = (input: string, c: keyof typeof CHANNEL) =>
    el('feColorMatrix', {
      in: input,
      type: 'matrix',
      values: CHANNEL[c],
      result: `c${c}`,
    })
  filter.append(
    blur,
    image,
    dR,
    dG,
    dB,
    pick('dr', 'r'),
    pick('dg', 'g'),
    pick('db', 'b'),
    el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }),
    el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen', result: 'rgb' }),
    el('feColorMatrix', {
      in: 'rgb',
      type: 'saturate',
      values: spec.saturate,
      result: 'sat',
    }),
  )
  if (spec.dim && spec.dim < 1) {
    const dim = el('feComponentTransfer', { in: 'sat' })
    for (const ch of ['feFuncR', 'feFuncG', 'feFuncB'])
      dim.appendChild(el(ch, { type: 'linear', slope: spec.dim }))
    filter.appendChild(dim)
  }
  defsElement().appendChild(filter)

  let last = ''
  let amount = 1
  const setScales = () => {
    dR.setAttribute(
      'scale',
      String(2 * spec.strength * (1 + spec.split) * amount),
    )
    dG.setAttribute('scale', String(2 * spec.strength * amount))
    dB.setAttribute(
      'scale',
      String(2 * spec.strength * (1 - spec.split) * amount),
    )
  }

  return {
    id,
    update(w, h, radius) {
      const W = Math.max(1, Math.round(w))
      const H = Math.max(1, Math.round(h))
      const R = Math.max(
        0,
        Math.min(Math.round(radius), Math.floor(Math.min(W, H) / 2)),
      )
      // The bending zone can't be wider than half the piece.
      const bezel = Math.max(
        4,
        Math.min(spec.bezel, Math.floor(Math.min(W, H) / 2) - 1),
      )
      const key = `${W}x${H}r${R}b${bezel}`
      if (key === last) return false
      last = key
      filter.setAttribute('width', String(W))
      filter.setAttribute('height', String(H))
      image.setAttribute('width', String(W))
      image.setAttribute('height', String(H))
      image.setAttribute('href', displacementMap(W, H, R, bezel))
      return true
    },
    setAmount(a) {
      amount = Math.max(0, Math.min(1, a))
      setScales()
    },
    remove() {
      filter.remove()
    },
  }
}
