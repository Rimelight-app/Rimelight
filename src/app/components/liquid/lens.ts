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

export type GlassThickness = 'tip' | 'thin' | 'bar' | 'thick'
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
  // Tooltips (follow-up 3): a small capsule of clear glass, the player bar's
  // material at a tooltip's size, dimmed like the bar for 4.5:1 text.
  tip: {
    regular: { bezel: 12, strength: 24, blur: 2, split: 0.1, saturate: 1.5 },
    clear: {
      bezel: 12,
      strength: 24,
      blur: 0,
      split: 0.1,
      saturate: 1.25,
      dim: 0.62,
    },
  },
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

  // Big pieces get a half-size map (the filter stretches it smoothly; the
  // map is a soft gradient): a quarter of the work and of the PNG to encode
  // when a panel, menu or Settings opens at a new size (follow-up 2).
  const k = w * h > 40_000 ? 0.5 : 1
  const cw = Math.max(1, Math.round(w * k))
  const ch = Math.max(1, Math.round(h * k))
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const img = ctx.createImageData(cw, ch)
  const data = img.data
  // Everything starts flat (128 = no shift); only the rim zone is worked out.
  new Uint32Array(data.buffer).fill(
    new Uint32Array(new Uint8Array([128, 128, 128, 255]).buffer)[0],
  )
  const hx = w / 2
  const hy = h / 2
  const ix = hx - r
  const iy = hy - r
  // Rows near the top and bottom (corners included) are done in full; the
  // rows between only near the left and right edges.
  const m = Math.max(r, bezel) + 1
  const pixel = (x: number, y: number) => {
    const px = (x + 0.5) / k - hx
    const py = (y + 0.5) / k - hy
    const ax = Math.abs(px)
    const ay = Math.abs(py)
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
    if (!(dist >= 0 && dist < bezel)) return
    nx *= Math.sign(px) || 1
    ny *= Math.sign(py) || 1
    const t = dist / bezel
    // Steep at the rim, zero where the flat middle starts.
    const mag = (1 - t) ** 2.2
    const i = (y * cw + x) * 4
    data[i] = Math.round(128 - 127 * nx * mag)
    data[i + 1] = Math.round(128 - 127 * ny * mag)
  }
  const mk = Math.ceil(m * k)
  for (let y = 0; y < ch; y++) {
    if (y < mk || y >= ch - mk) {
      for (let x = 0; x < cw; x++) pixel(x, y)
    } else {
      const edge = Math.min(Math.ceil(m * k), cw)
      for (let x = 0; x < edge; x++) pixel(x, y)
      for (let x = Math.max(edge, cw - edge); x < cw; x++) pixel(x, y)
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

/**
 * One row of the saturate matrix (and the dim), for one colour channel: the
 * channel pick after each bend does the saturation and dimming too, so the
 * filter needs no separate passes for them (follow-up 2: every pass runs over
 * the whole piece on every frame while the page scrolls under it).
 */
function pickRow(c: 0 | 1 | 2, saturate: number, dim: number) {
  const s = saturate
  const rows = [
    [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
  ]
  const row = rows[c].map((v) => +(v * dim).toFixed(4))
  const zero = '0 0 0 0 0'
  const out = [zero, zero, zero]
  out[c] = `${row.join(' ')} 0 0`
  return `${out.join('  ')}  0 0 0 1 0`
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
  // The passes: [blur] → map → bend R, G, B by slightly different amounts →
  // keep one channel of each (saturated and dimmed there) → add them up.
  const source = spec.blur > 0 ? 'blurred' : 'SourceGraphic'
  if (spec.blur > 0)
    filter.appendChild(
      el('feGaussianBlur', {
        in: 'SourceGraphic',
        stdDeviation: spec.blur,
        result: 'blurred',
      }),
    )
  const image = el('feImage', {
    x: 0,
    y: 0,
    preserveAspectRatio: 'none',
    result: 'map',
  })
  const displace = (k: number, result: string) =>
    el('feDisplacementMap', {
      in: source,
      in2: 'map',
      scale: 2 * spec.strength * k,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result,
    })
  const dR = displace(1 + spec.split, 'dr')
  const dG = displace(1, 'dg')
  const dB = displace(1 - spec.split, 'db')
  const pick = (input: string, c: 0 | 1 | 2, result: string) =>
    el('feColorMatrix', {
      in: input,
      type: 'matrix',
      values: pickRow(c, spec.saturate, spec.dim ?? 1),
      result,
    })
  const add = (a: string, b: string, result?: string) =>
    el('feComposite', {
      in: a,
      in2: b,
      operator: 'arithmetic',
      k1: 0,
      k2: 1,
      k3: 1,
      k4: 0,
      ...(result ? { result } : {}),
    })
  filter.append(
    image,
    dR,
    dG,
    dB,
    pick('dr', 0, 'cr'),
    pick('dg', 1, 'cg'),
    pick('db', 2, 'cb'),
    add('cr', 'cg', 'rg'),
    add('rg', 'cb'),
  )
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
