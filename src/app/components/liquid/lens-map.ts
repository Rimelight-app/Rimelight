/**
 * The Liquid Glass displacement map's pixels (0.7.0, moved here in 0.7.1 so
 * the lens-map worker can draw them off the main thread). Pure: no DOM.
 *
 * Red = x, green = y, 128 = no shift. Inside the rim zone each pixel points
 * inward along the edge normal, by an amount that falls off from the rim to
 * the flat middle (a convex, squircle-like glass edge). `k` < 1 draws it
 * smaller (the filter stretches it back; the map is a soft gradient).
 */
export interface MapRequest {
  w: number
  h: number
  r: number
  bezel: number
}

/** Big pieces get a half-size map: a quarter of the work and of the PNG. */
export function mapScale(w: number, h: number) {
  return w * h > 40_000 ? 0.5 : 1
}

export function mapKey({ w, h, r, bezel }: MapRequest) {
  return `${w}x${h}r${r}b${bezel}`
}

export function drawDisplacement({ w, h, r, bezel }: MapRequest) {
  const k = mapScale(w, h)
  const cw = Math.max(1, Math.round(w * k))
  const ch = Math.max(1, Math.round(h * k))
  const data = new Uint8ClampedArray(cw * ch * 4)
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
  return { data, cw, ch }
}

/** What the cache knows of a map, for choosing which to drop. */
export interface CachedMap {
  key: string
  /** Pieces showing it now: never dropped. */
  users: number
  /** Last use (ms). */
  used: number
  bytes: number
}

/**
 * Which maps to drop so the cache is back within `maxEntries` and
 * `maxBytes`: unused ones, least recently used first. Maps in use stay even
 * if that leaves the cache over its limits.
 */
export function mapsToDrop(
  maps: CachedMap[],
  maxEntries: number,
  maxBytes: number,
): string[] {
  let count = maps.length
  let bytes = maps.reduce((a, m) => a + m.bytes, 0)
  const out: string[] = []
  const idle = maps.filter((m) => m.users === 0).sort((a, b) => a.used - b.used)
  for (const m of idle) {
    if (count <= maxEntries && bytes <= maxBytes) break
    out.push(m.key)
    count--
    bytes -= m.bytes
  }
  return out
}
