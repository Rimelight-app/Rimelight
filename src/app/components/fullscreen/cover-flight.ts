import { coverEdge, times } from '@/design/tokens'
import { usePlayerStore } from '@/store/player.store'
import { useThemeStore } from '@/store/theme.store'
import { logger } from '@/utils/logger'
import {
  type Box,
  boxOf,
  cornerFrames,
  LAND,
  opacityFrames,
  poseAt,
  type Rect,
  type StayReason,
  smallOpacity,
  TRAVEL_EASING,
  transformAt,
  tripMs,
  whyStay,
} from './cover-flight-rules'

/**
 * One picture that travels between the player bar's cover and the fullscreen
 * player's (0.7.5). It is drawn in a layer of its own above the sheet; the
 * two real covers keep their place and only stop being drawn while it is on
 * its way. The sheet's own motion belongs to sheet-motion.ts, which starts
 * and turns this one with the same progress and the same clock.
 *
 * Nothing here waits: a cover that can't travel (see whyStay) simply stays,
 * and the sheet opens and closes as usual. The reason is kept for the log.
 */

type Ends = { bar: Box; full: Box }
type Trip = { from: number; to: 0 | 1 }

/** The two covers' picture boxes, set by the components that own them. */
const covers: { bar: HTMLElement | null; full: HTMLElement | null } = {
  bar: null,
  full: null,
}
export const setBarCover = (el: HTMLElement | null) => {
  covers.bar = el
}
export const setFullCover = (el: HTMLElement | null) => {
  covers.full = el
}

/** What happened to the latest trips, newest last (tests and the log). */
export const flightLog: {
  to: 0 | 1
  result: 'flew' | 'turned' | 'landed' | 'stopped' | 'stayed'
  reason?: StayReason | string
}[] = []
function note(entry: (typeof flightLog)[number]) {
  flightLog.push(entry)
  if (flightLog.length > 50) flightLog.shift()
  if (entry.reason)
    logger.info(`[Cover] ${entry.result} (${entry.reason})`, { to: entry.to })
}

const picture = (box: HTMLElement | null) =>
  [...(box?.querySelectorAll('img') ?? [])].at(-1) ?? null
const loaded = (img: HTMLImageElement | null): img is HTMLImageElement =>
  Boolean(img?.complete && img.naturalWidth > 0)

/** The artwork a cover URL shows, whatever its size. */
function artOf(src: string | undefined) {
  try {
    return new URL(src ?? '').searchParams.get('id')
  } catch {
    return null
  }
}

/**
 * The bar's picture of this artwork when it is loaded: the fullscreen cover
 * shows it at once and changes to the big one when that is ready.
 */
export function barStill(coverArt: string | undefined) {
  const img = picture(covers.bar)
  return coverArt && loaded(img) && artOf(img.src) === coverArt
    ? { src: img.src, cors: img.crossOrigin !== null }
    : undefined
}

let bigPicture: HTMLImageElement | null = null
/** Keeps the decoded big cover of the song that plays, for the next trip. */
export function setBigPicture(img: HTMLImageElement | null) {
  bigPicture = img
  layer?.sharpen()
}

const rectOf = (el: HTMLElement | null, shift = 0): Rect | null => {
  if (!el?.isConnected) return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top - shift, width: r.width, height: r.height }
}
const radiusOf = (el: HTMLElement) =>
  Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0

const div = (style: Partial<CSSStyleDeclaration>, ...children: Node[]) => {
  const el = document.createElement('div')
  Object.assign(el.style, style)
  el.append(...children)
  return el
}
function copyOf(img: HTMLImageElement) {
  const copy = new Image()
  if (img.crossOrigin !== null) copy.crossOrigin = img.crossOrigin
  copy.decoding = 'sync'
  copy.alt = ''
  copy.src = img.currentSrc || img.src
  Object.assign(copy.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  })
  return copy
}

const FILL = { position: 'absolute', inset: '0' } as const

/** The travelling picture's elements and animations. */
class Layer {
  readonly root: HTMLElement
  private readonly big: HTMLElement
  private readonly bigClip: HTMLElement
  private readonly shadow: HTMLElement
  private readonly edge: HTMLElement
  private readonly small: HTMLElement
  private readonly smallClip: HTMLElement
  private animations: Animation[] = []
  private frames = 0
  private stops: (() => void)[] = []

  constructor(
    readonly song: string,
    readonly art: string,
    readonly ends: Ends,
    bar: HTMLElement,
    full: HTMLElement,
    still: HTMLImageElement,
    best: HTMLImageElement,
  ) {
    const { side } = ends.full
    const clip = () => div({ ...FILL, overflow: 'hidden' })
    this.bigClip = clip()
    this.bigClip.append(copyOf(best))
    this.smallClip = clip()
    this.smallClip.append(copyOf(still))
    // The fullscreen cover's own shadow and hairline, so landing changes
    // nothing. The hairline goes along; the shadow comes in at the end.
    this.shadow = div({
      ...FILL,
      boxShadow: getComputedStyle(full).boxShadow,
      opacity: '0',
    })
    this.edge = div({ ...FILL, boxShadow: coverEdge })
    this.shadow.style.borderRadius = `${ends.full.radius}px`
    const mover = (size: number, ...children: Node[]) =>
      div(
        {
          position: 'absolute',
          left: '0',
          top: '0',
          width: `${size}px`,
          height: `${size}px`,
          willChange: 'transform',
        },
        ...children,
      )
    this.big = mover(side, this.shadow, this.edge, this.bigClip)
    // Laid out at the bar's size, so it is drawn at about that size: the big
    // one shrunk eight times would shimmer (see smallOpacity).
    this.small = mover(ends.bar.side, this.smallClip)
    // The bar's cover is darkened under the pointer, with an icon: that
    // fades as the picture lifts instead of vanishing.
    const hover = bar.querySelector<HTMLElement>('[data-cover-hover]')
    const shade = hover ? Number(getComputedStyle(hover).opacity) : 0
    this.root = div(
      {
        position: 'fixed',
        inset: '0',
        zIndex: '45',
        pointerEvents: 'none',
        overflow: 'hidden',
        contain: 'layout paint style',
      },
      this.big,
      this.small,
    )
    this.root.setAttribute('aria-hidden', 'true')
    this.root.dataset.testid = 'cover-flight'
    if (shade > 0.05 && hover)
      for (const c of [this.bigClip, this.smallClip]) {
        const s = div({
          ...FILL,
          backgroundColor: getComputedStyle(hover).backgroundColor,
        })
        c.append(s)
        s.animate([{ opacity: shade }, { opacity: 0 }], {
          duration: times.coverShade,
          fill: 'forwards',
        })
      }
    document.body.append(this.root)
    // The real covers go in the frame that draws this one in their place. Its
    // pictures are the ones on screen, so they are normally there at once;
    // otherwise the covers stay until they have been drawn.
    const hide = () => {
      bar.dataset.coverAway = ''
      full.dataset.coverAway = ''
    }
    if ([...this.root.querySelectorAll('img')].every(loaded)) hide()
    else
      this.frames = requestAnimationFrame(() => {
        this.frames = requestAnimationFrame(hide)
      })
    this.watch(bar, full)
  }

  /** Anything that makes the two ends wrong ends the trip for the picture. */
  private watch(bar: HTMLElement, full: HTMLElement) {
    const stop = (reason: string) => () => stopFlight(reason)
    const on = <K extends keyof WindowEventMap>(type: K, reason: string) => {
      const f = stop(reason)
      window.addEventListener(type, f)
      this.stops.push(() => window.removeEventListener(type, f))
    }
    on('resize', 'resized')
    this.stops.push(
      useThemeStore.subscribe(stop('theme changed')),
      usePlayerStore.subscribe((s) => {
        const song = s.songlist.currentSong
        if (song?.id !== this.song || song?.coverArt !== this.art)
          stopFlight('song changed')
      }),
    )
    const live = (e: Event) =>
      e.target instanceof HTMLVideoElement && stopFlight('live cover started')
    for (const box of [bar, full]) {
      box.addEventListener('playing', live, true)
      this.stops.push(() => box.removeEventListener('playing', live, true))
    }
    // Another scale (a second screen): the ends are measured in CSS pixels,
    // which stay, but the pictures were drawn for the old one.
    const scale = window.matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
    const rescaled = stop('scale changed')
    scale.addEventListener('change', rescaled)
    this.stops.push(() => scale.removeEventListener('change', rescaled))
  }

  /** The big cover arrived on the way: same place, same crop, sharper. */
  sharpen() {
    if (!bigPicture || artOf(bigPicture.src) !== this.art) return
    const now = this.bigClip.querySelector('img')
    if (!now || now.src === bigPicture.src) return
    const next = copyOf(bigPicture)
    // Over the old one, which stays until this one is drawn.
    now.after(next)
    next.decode().then(
      () => requestAnimationFrame(() => now.remove()),
      () => next.remove(),
    )
  }

  /** Sets off (or turns round) with the sheet: same duration, same curve. */
  travel({ from, to }: Trip) {
    const { bar, full } = this.ends
    const timing = {
      duration: tripMs(from, to),
      easing: TRAVEL_EASING,
      fill: 'both' as const,
    }
    const small = smallOpacity(bar, full)
    const last = this.animations
    const flat = (p: number) => 1 - poseAt(bar, full, p).shadow
    // The small one only moves while it can be seen: its layer is drawn for
    // the largest size of its whole path.
    const seen = small.turns[1]
    const smallAt = (p: number) => {
      const at = Math.min(p, seen)
      const pose = poseAt(bar, full, at)
      const h = bar.side / 2
      return `translate(${pose.x - h}px, ${pose.y - h}px) scale(${pose.side / bar.side})`
    }
    const offsets = opacityFrames(from, to, small.at, small.turns)
    const corners = cornerFrames(bar, full, from, to)
    this.animations = [
      this.big.animate(
        [
          { transform: transformAt(bar, full, from) },
          { transform: transformAt(bar, full, to) },
        ],
        timing,
      ),
      this.bigClip.animate(corners, timing),
      this.edge.animate(corners, timing),
      this.edge.animate(opacityFrames(from, to, flat, [LAND]), timing),
      this.shadow.animate(
        opacityFrames(from, to, (p) => 1 - flat(p), [LAND]),
        timing,
      ),
      this.small.animate(
        offsets.map((f) => ({
          offset: f.offset,
          transform: smallAt(from + (to - from) * f.offset),
        })),
        timing,
      ),
      this.small.animate(offsets, timing),
      this.smallClip.animate(
        corners.map((c) => {
          const p = Math.min(from + (to - from) * c.offset, seen)
          const pose = poseAt(bar, full, p)
          return {
            offset: c.offset,
            borderRadius: `${(pose.radius * bar.side) / pose.side}px`,
          }
        }),
        timing,
      ),
    ]
    for (const a of last) a.cancel()
  }

  /** Every animation of the trip, for the tests to hold and step. */
  get running() {
    return this.animations
  }

  private restore() {
    cancelAnimationFrame(this.frames)
    for (const off of this.stops.splice(0)) off()
    for (const el of [covers.bar, covers.full]) delete el?.dataset.coverAway
  }

  /** Arrived: the real cover is drawn again under this one, which goes once
   * that has happened. */
  land() {
    this.restore()
    // The real shadow is back; two would be darker.
    this.shadow.style.display = 'none'
    this.edge.style.display = 'none'
    requestAnimationFrame(() => requestAnimationFrame(() => this.remove()))
  }

  /** Given up: the real covers are back in the same frame. */
  drop() {
    this.restore()
    this.remove()
  }

  private remove() {
    for (const a of this.animations.splice(0)) a.cancel()
    this.root.remove()
    this.root.replaceChildren()
  }
}

let layer: Layer | null = null

/**
 * The sheet sets off from `from` (0 or 1 at rest, in between when it turns
 * round). `sheetShift`: how far below its place the sheet is drawn now, to
 * measure where the fullscreen cover will rest.
 */
export function fly(
  trip: Trip,
  { still, sheetShift }: { still: boolean; sheetShift: number },
) {
  if (layer) {
    // Turned round on its way: the same picture goes back from where it is.
    layer.travel(trip)
    note({ to: trip.to, result: 'turned' })
    return
  }
  // Only from rest: half-way there is no picture to pick up.
  if (trip.from !== 0 && trip.from !== 1) return
  const { bar, full } = covers
  const song = usePlayerStore.getState().songlist.currentSong
  const small = picture(bar)
  const shown = picture(full)
  const barRect = rectOf(bar)
  const fullRect = rectOf(full, sheetShift)
  const reason = !song?.id
    ? 'no-song'
    : whyStay({
        still,
        coverArt: song.coverArt,
        live: Boolean(
          bar?.querySelector('video') || full?.querySelector('video'),
        ),
        decoded: loaded(small),
        sameArt: artOf(small?.src) === song.coverArt,
        bar: barRect,
        full: fullRect,
        view: { width: window.innerWidth, height: window.innerHeight },
      })
  if (reason || !bar || !full || !barRect || !fullRect || !small) {
    note({ to: trip.to, result: 'stayed', reason: reason ?? 'cover-hidden' })
    return
  }
  const best = [bigPicture, shown, small].find(
    (i): i is HTMLImageElement => loaded(i) && artOf(i.src) === song.coverArt,
  )
  layer = new Layer(
    song.id,
    song.coverArt,
    {
      bar: boxOf(barRect, radiusOf(bar)),
      full: boxOf(fullRect, radiusOf(full)),
    },
    bar,
    full,
    small,
    best ?? small,
  )
  layer.travel(trip)
  note({ to: trip.to, result: 'flew' })
}

/** The sheet has arrived. */
export function landFlight(to: 0 | 1) {
  if (!layer) return
  layer.land()
  layer = null
  note({ to, result: 'landed' })
}

/** Something changed under way: ordinary covers, ordinary motion. */
export function stopFlight(reason: string) {
  if (!layer) return
  layer.drop()
  layer = null
  note({ to: 0, result: 'stopped', reason })
}

/** For the tests: the picture's animations, or null when none travels. */
export const flightAnimations = () => layer?.running ?? null
