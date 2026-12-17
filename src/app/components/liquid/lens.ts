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

import {
  drawDisplacement,
  type MapRequest,
  mapKey,
  mapScale,
  mapsToDrop,
} from './lens-map'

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

// ---------------------------------------------------------------- maps
// Displacement maps (lens-map.ts), made once per size and shared by every
// piece of that size. 0.7.1: drawn and PNG-encoded by a worker
// (lens-map.worker.ts) instead of on the main thread; a piece keeps the map
// it has while a new size is made (a window resize), and a new piece borrows
// a map of another size for the frames until its own is ready.

interface MapEntry extends MapRequest {
  url: string
  /** Lenses showing it. */
  users: number
  used: number
  /** A blob: URL (worker) to revoke when dropped; data: URLs need not. */
  blob: boolean
  /** Rough memory: the decoded map (4 bytes a pixel) plus its PNG. */
  bytes: number
}

/** The cache's limits: maps kept for reuse when nothing shows them. */
export const MAP_CACHE_MAX_ENTRIES = 48
export const MAP_CACHE_MAX_BYTES = 24 * 1024 * 1024
/** The worker is shut down after this long without work. */
const WORKER_IDLE_MS = 30_000
/** A piece that keeps changing size gets its new map once it is still. */
export const MAP_SETTLE_MS = 100

const maps = new Map<string, MapEntry>()
const pending = new Map<string, Promise<MapEntry | null>>()
let worker: Worker | null | undefined
let workerFailed = false
let workerIdle = 0
let nextId = 0
const waiting = new Map<number, (r: { blob?: Blob; error?: string }) => void>()

function stopWorkerWhenIdle() {
  window.clearTimeout(workerIdle)
  workerIdle = window.setTimeout(() => {
    if (waiting.size || !worker) return
    worker.terminate()
    worker = undefined
  }, WORKER_IDLE_MS)
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  if (workerFailed) return null
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined')
      throw new Error('no worker')
    worker = new Worker(new URL('./lens-map.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = (
      e: MessageEvent<{ id: number; blob?: Blob; error?: string }>,
    ) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
    worker.onerror = () => {
      // Draw on the main thread from now on.
      worker?.terminate()
      worker = null
      workerFailed = true
      for (const [, done] of waiting) done({ error: 'worker failed' })
      waiting.clear()
    }
  } catch {
    worker = null
  }
  return worker
}

/** The same picture on the main thread (no worker): a data: URL. */
function drawHere(req: MapRequest): string {
  const { data, cw, ch } = drawDisplacement(req)
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.putImageData(new ImageData(data, cw, ch), 0, 0)
  return canvas.toDataURL('image/png')
}

let cacheBytes = 0

/**
 * Drops maps that nothing shows, the least recently used first, until the
 * cache is within its entry and memory limits (a shown map is never dropped).
 */
function trimCache() {
  const drop = mapsToDrop(
    [...maps.entries()].map(([key, e]) => ({
      key,
      users: e.users,
      used: e.used,
      bytes: e.bytes,
    })),
    MAP_CACHE_MAX_ENTRIES,
    MAP_CACHE_MAX_BYTES,
  )
  for (const key of drop) {
    const e = maps.get(key)
    if (!e) continue
    maps.delete(key)
    cacheBytes -= e.bytes
    if (e.blob) URL.revokeObjectURL(e.url)
  }
}

function store(
  req: MapRequest,
  url: string,
  blob: boolean,
  encoded: number,
): MapEntry {
  const k = mapScale(req.w, req.h)
  const bytes = Math.round(req.w * k) * Math.round(req.h * k) * 4 + encoded
  const entry: MapEntry = {
    ...req,
    url,
    users: 0,
    used: performance.now(),
    blob,
    bytes,
  }
  maps.set(mapKey(req), entry)
  cacheBytes += bytes
  trimCache()
  return entry
}

/** For the tests and the soak run: what the cache holds. */
export function lensMapStats() {
  let blobUrls = 0
  let inUse = 0
  for (const e of maps.values()) {
    if (e.blob) blobUrls++
    if (e.users > 0) inUse++
  }
  return {
    entries: maps.size,
    bytes: cacheBytes,
    blobUrls,
    inUse,
    pending: pending.size,
    worker: worker ? 'running' : workerFailed ? 'failed' : 'stopped',
  }
}

function requestMap(req: MapRequest): Promise<MapEntry | null> {
  const key = mapKey(req)
  const have = maps.get(key)
  if (have) return Promise.resolve(have)
  const already = pending.get(key)
  if (already) return already
  const w = getWorker()
  const here = () => {
    const url = drawHere(req)
    return store(req, url, false, url.length)
  }
  // One worker: maps are made one at a time, in order.
  const p: Promise<MapEntry | null> = w
    ? new Promise<{ blob?: Blob; error?: string }>((resolve) => {
        const id = ++nextId
        waiting.set(id, resolve)
        w.postMessage({ id, ...req })
      }).then((r) => {
        stopWorkerWhenIdle()
        return r.blob
          ? store(req, URL.createObjectURL(r.blob), true, r.blob.size)
          : here()
      })
    : Promise.resolve(here())
  pending.set(key, p)
  p.finally(() => pending.delete(key))
  return p
}

/** Any finished map with the same corner and rim, for a new piece to borrow. */
function borrow(req: MapRequest): MapEntry | null {
  let best: MapEntry | null = null
  for (const e of maps.values()) {
    if (e.r !== req.r || e.bezel !== req.bezel) continue
    const d = Math.abs(e.w - req.w) + Math.abs(e.h - req.h)
    if (!best || d < Math.abs(best.w - req.w) + Math.abs(best.h - req.h))
      best = e
  }
  return best
}

/**
 * Map sizes are rounded up to 4 px above 64 px (the filter stretches the map
 * to the piece): tooltips and menus of nearly the same size share one, and a
 * window resize needs a quarter as many. The rim moves by less than a pixel.
 */
const quantize = (n: number) => (n > 64 ? Math.ceil(n / 4) * 4 : n)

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
/**
 * RIMELIGHT_LENS=rim (0.7.1, for comparing on real hardware before one is
 * kept): the red, green and blue bending runs only in four strips along the
 * edges, where the map bends anything; the flat middle gets the same colour
 * treatment in one pass. Same picture, fewer pixels through the three
 * displacement passes on big pieces. Not on by default until measured on a
 * GPU (an SVG filter's cost on the GPU doesn't follow its primitive count).
 */
const RIM_ONLY =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('lens') === 'rim'

/** All three channels' rows of pickRow at once (the flat middle). */
function fullMatrix(saturate: number, dim: number) {
  return [0, 1, 2]
    .map((c) => pickRow(c as 0 | 1 | 2, saturate, dim).split('  ')[c])
    .concat('0 0 0 1 0')
    .join('  ')
}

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
  // One bending chain: displace R, G, B → keep a channel each → add up.
  const chain = (tag: string) => {
    const dr = displace(1 + spec.split, `dr${tag}`)
    const dg = displace(1, `dg${tag}`)
    const db = displace(1 - spec.split, `db${tag}`)
    const prims = [
      dr,
      dg,
      db,
      pick(`dr${tag}`, 0, `cr${tag}`),
      pick(`dg${tag}`, 1, `cg${tag}`),
      pick(`db${tag}`, 2, `cb${tag}`),
      add(`cr${tag}`, `cg${tag}`, `rg${tag}`),
      add(`rg${tag}`, `cb${tag}`, `out${tag}`),
    ]
    return { dr, dg, db, prims }
  }
  const chains = RIM_ONLY ? [0, 1, 2, 3].map((i) => chain(`${i}`)) : [chain('')]
  filter.append(image)
  if (RIM_ONLY) {
    filter.append(
      el('feColorMatrix', {
        in: source,
        type: 'matrix',
        values: fullMatrix(spec.saturate, spec.dim ?? 1),
        result: 'mid',
      }),
    )
    for (const c of chains) filter.append(...c.prims)
    const merge = el('feMerge', {})
    for (const r of ['mid', 'out0', 'out1', 'out2', 'out3'])
      merge.appendChild(el('feMergeNode', { in: r }))
    filter.append(merge)
  } else {
    filter.append(...chains[0].prims)
  }
  /** The four strips' boxes (x, y, w, h); the whole piece when too thin. */
  const placeStrips = (W: number, H: number, m: number) => {
    if (!RIM_ONLY) return
    const thin = 2 * m >= Math.min(W, H)
    const boxes = thin
      ? [
          [0, 0, W, H],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ]
      : [
          [0, 0, W, m],
          [0, H - m, W, m],
          [0, m, m, H - 2 * m],
          [W - m, m, m, H - 2 * m],
        ]
    chains.forEach((c, i) => {
      const [x, y, w, h] = boxes[i]
      for (const p of c.prims) {
        p.setAttribute('x', String(x))
        p.setAttribute('y', String(y))
        p.setAttribute('width', String(w))
        p.setAttribute('height', String(h))
      }
    })
  }
  defsElement().appendChild(filter)

  let last = ''
  let amount = 1
  let shown: MapEntry | null = null
  let wanted = ''
  let removed = false
  let settle = 0
  const release = () => {
    if (!shown) return
    shown.users--
    if (shown.users === 0) trimCache()
    shown = null
  }
  const show = (entry: MapEntry) => {
    if (shown === entry) return
    release()
    shown = entry
    entry.users++
    entry.used = performance.now()
    image.setAttribute('href', entry.url)
  }
  const setScales = () => {
    for (const { dr, dg, db } of chains) {
      dr.setAttribute(
        'scale',
        String(2 * spec.strength * (1 + spec.split) * amount),
      )
      dg.setAttribute('scale', String(2 * spec.strength * amount))
      db.setAttribute(
        'scale',
        String(2 * spec.strength * (1 - spec.split) * amount),
      )
    }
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
      placeStrips(W, H, Math.max(R, bezel) + 1)
      const req = { w: quantize(W), h: quantize(H), r: R, bezel }
      const mk = mapKey(req)
      wanted = mk
      window.clearTimeout(settle)
      const ready = maps.get(mk)
      if (ready) {
        show(ready)
        return true
      }
      // A result that arrives after a newer size was asked for is dropped.
      const fetch = () =>
        requestMap(req).then((entry) => {
          if (entry && !removed && wanted === mk) show(entry)
        })
      if (shown) {
        // Changing size (a window drag, a panel sliding): the map it has is
        // stretched to the new size; the new one is made once it is still.
        settle = window.setTimeout(fetch, MAP_SETTLE_MS)
        return true
      }
      // A new piece: a map of another size for the frames until its own is
      // ready.
      const near = borrow(req)
      if (near) show(near)
      fetch()
      return true
    },
    setAmount(a) {
      amount = Math.max(0, Math.min(1, a))
      setScales()
    },
    remove() {
      removed = true
      window.clearTimeout(settle)
      release()
      filter.remove()
    },
  }
}
