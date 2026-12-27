import type {
  MiniCommand,
  MiniSettings,
  MiniState,
  MiniWindowEvent,
} from '../../../preload/mini-types.ts'

/**
 * The mini player's window in numbers, and what may come from its page
 * (0.8.1). Pure: tools/dev-rig/mini-unit.mjs runs it with Node.
 */

export type Rect = { x: number; y: number; width: number; height: number }

export const SMALLEST = { width: 200, height: 64 }
/** A Card, at the bottom right. */
export const FIRST = { width: 340, height: 124 }
/** From this close to an edge it goes to GAP from it. */
const NEAR = 30
export const GAP = 12

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(Math.max(lo, hi), v))

/** Moved so that it is whole on the screen. */
const within = (r: Rect, area: Rect): Rect => ({
  ...r,
  x: Math.round(clamp(r.x, area.x, area.x + area.width - r.width)),
  y: Math.round(clamp(r.y, area.y, area.y + area.height - r.height)),
})

/** The bottom right corner of a screen's free part. */
export const corner = (
  area: Rect,
  { width, height }: { width: number; height: number },
): Rect =>
  within(
    {
      x: area.x + area.width - width - GAP,
      y: area.y + area.height - height - GAP,
      width,
      height,
    },
    area,
  )

export function snap(r: Rect, area: Rect): Rect {
  let { x, y } = r
  const right = area.x + area.width - r.width
  const bottom = area.y + area.height - r.height
  if (Math.abs(x - area.x) < NEAR) x = area.x + GAP
  else if (Math.abs(right - x) < NEAR) x = right - GAP
  if (Math.abs(y - area.y) < NEAR) y = area.y + GAP
  else if (Math.abs(bottom - y) < NEAR) y = bottom - GAP
  return { ...r, x, y }
}

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

const distance = (a: Rect, b: Rect) =>
  Math.hypot(
    a.x + a.width / 2 - (b.x + b.width / 2),
    a.y + a.height / 2 - (b.y + b.height / 2),
  )

/** Whole numbers, not smaller than allowed; null: not a size. */
export function sizeOf(v: unknown): { width: number; height: number } | null {
  const { width, height } = (v ?? {}) as Partial<Rect>
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  return {
    width: Math.max(SMALLEST.width, Math.round(width as number)),
    height: Math.max(SMALLEST.height, Math.round(height as number)),
  }
}

/**
 * Where it opens. `saved`: how it was closed last. `areas`: the free part of
 * every screen, the current one first. The place is kept while at least half
 * of the window is on a screen, and then moved inside; a place that no longer
 * exists goes to the nearest corner of the nearest screen.
 */
export function openAt(saved: unknown, areas: Rect[]): Rect {
  const [here] = areas
  const size = sizeOf(saved) ?? FIRST
  const { x, y } = (saved ?? {}) as Partial<Rect>
  const fit = (area: Rect) => ({
    width: Math.min(size.width, Math.floor(area.width)),
    height: Math.min(size.height, Math.floor(area.height)),
  })
  if (!Number.isFinite(x) || !Number.isFinite(y)) return corner(here, fit(here))
  const was = { x: x as number, y: y as number, ...size }
  const most = areas.reduce((a, b) =>
    overlap(was, b) > overlap(was, a) ? b : a,
  )
  if (overlap(was, most) * 2 >= size.width * size.height) {
    return within({ ...was, ...fit(most) }, most)
  }
  const near = areas.reduce((a, b) =>
    distance(was, b) < distance(was, a) ? b : a,
  )
  const s = fit(near)
  const left = was.x + size.width / 2 < near.x + near.width / 2
  const top = was.y + size.height / 2 < near.y + near.height / 2
  return within(
    {
      ...s,
      x: left ? near.x + GAP : near.x + near.width - s.width - GAP,
      y: top ? near.y + GAP : near.y + near.height - s.height - GAP,
    },
    near,
  )
}

/** All on: how a new profile starts. */
export const MINI_DEFAULTS: MiniSettings = {
  keepOnTop: true,
  minimizeMain: true,
  lyrics: true,
  nextSongs: true,
  wheelVolume: true,
  snap: true,
  allWorkspaces: true,
}

/** The settings of a state from the main window; what is missing is on. */
export const settingsOf = (state: MiniState | null): MiniSettings => ({
  ...MINI_DEFAULTS,
  ...state?.settings,
})

const PLAIN = new Set([
  'playPause',
  'next',
  'previous',
  'like',
  'shuffle',
  'repeat',
  'back',
])

/** What the page may ask for, and nothing else. */
export function readCommand(v: unknown): MiniCommand | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Record<string, unknown>
  const num = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n)
  if (typeof c.do !== 'string') return null
  if (PLAIN.has(c.do)) return { do: c.do } as MiniCommand
  if (c.do === 'seek' && num(c.seconds) && c.seconds >= 0)
    return { do: 'seek', seconds: c.seconds }
  if (c.do === 'volume' && typeof c.up === 'boolean')
    return { do: 'volume', up: c.up }
  if (c.do === 'keepOnTop' && typeof c.on === 'boolean')
    return { do: 'keepOnTop', on: c.on }
  if (
    c.do === 'play' &&
    Number.isInteger(c.index) &&
    (c.index as number) >= 0 &&
    typeof c.key === 'string' &&
    c.key.length < 400
  )
    return { do: 'play', index: c.index as number, key: c.key }
  return null
}

export function readWindowEvent(v: unknown): MiniWindowEvent | null {
  if (!v || typeof v !== 'object') return null
  const e = v as Record<string, unknown>
  const num = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000
  switch (e.window) {
    case 'ready':
    case 'dragging':
      return { window: e.window }
    case 'drag':
    case 'dropped':
      return num(e.x) && num(e.y) ? { window: e.window, x: e.x, y: e.y } : null
    case 'resize':
      return num(e.width) && num(e.height)
        ? { window: 'resize', width: e.width, height: e.height }
        : null
    default:
      return null
  }
}
