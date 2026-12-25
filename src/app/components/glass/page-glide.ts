import { useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'
import { CLOSE_MS, OPEN_MS, usePanelMotion } from './panel-motion'
import { glide } from './running-glide'

/**
 * The page making room for the right-hand panel (0.8.0). Until 0.7.5 its edge
 * moved with the panel, so everything on it was laid out again on every frame.
 * Now it takes its new width in one step, and what is on it glides there from
 * where it was drawn: covers are moved and scaled, frames stretch only their
 * background, everything else is only moved, never scaled. All of it is
 * position and scale, so the graphics card does it alone, in the panel's own
 * time and curve. Turned round half-way, it starts from where things are and
 * takes as long as the panel, whose way back CSS shortens.
 *
 * Nothing on a page has to say how it moves. Two things have to be marked:
 *   data-stretch   is scaled as a whole: covers, bars
 *   .cp-frame      a card on the page; its background is a layer of its own
 */

/** As in index.css, --cp-settle: the panel's own curve. */
const SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/** What has a place of its own to keep when the page's width jumps. */
export interface PageFollower {
  /** Just before. `wider`: by how much, pixels; negative when it narrows. */
  before?: (wider: number) => void
  /** Just after, before anything is drawn. */
  after?: () => void
  /** The panel has arrived and nothing moves any more. */
  rest?: () => void
}
const followers = new Set<PageFollower>()
export function followPage(follower: PageFollower) {
  followers.add(follower)
  return () => {
    followers.delete(follower)
  }
}

const inset = () =>
  document.querySelector<HTMLElement>('[data-slot=page-inset]')

/** How much of the page the panel takes: its width and the gap beside it. */
export const panelRoom = () =>
  (Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      '--side-panel-width',
    ),
  ) || 0) + 12
export const pageHasPanel = () => Boolean(inset()?.hasAttribute('data-panel'))

// ---------------------------------------------------------------- places

interface Place {
  box: DOMRect
  /** The row a list's element had: scrolling may give it another one. */
  row?: string
}
type Places = Map<Element, Place>

/** Never looked into: nothing in them moves by itself. */
const WHOLE = /^(svg|button|img|video|canvas|input)$/i
const isWhole = (el: Element) =>
  WHOLE.test(el.tagName) || el.hasAttribute('data-stretch')

/** Beyond the view: rows get shorter, so some from below come into it. */
const ABOVE = 260
const BELOW = 520
/** Half-way, what is in a card hangs out of it: its cover is still larger. */
const HANGS = 100

function readPlaces(roots: Element[], view: DOMRect) {
  const places: Places = new Map()
  const read = (el: Element) => {
    const box = el.getBoundingClientRect()
    if (box.width || box.height) {
      if (box.bottom < view.top - ABOVE || box.top > view.bottom + BELOW) return
      places.set(el, { box, row: (el as HTMLElement).dataset?.rowIndex })
    }
    if (isWhole(el)) return
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) read(c)
  }
  for (const root of roots) read(root)
  return places
}

interface Move {
  el: Element
  /** From here to its place. */
  x: number
  y: number
  scale?: string
  /** Only its ::before: a frame's background. */
  frame?: boolean
  /** A table row's own colour (the song that plays): lent to its ::before. */
  lit?: string
  /** Never in view, at neither end: a carousel's next cards. */
  hidden?: boolean
}

const differs = (a: number, b: number) => Math.abs(a - b) > 0.1

/** It keeps its outer size and makes room inside, with its padding. */
const padded = (el: Element) =>
  el.classList.contains('cp-page-in') ||
  el.hasAttribute('data-radix-scroll-area-viewport')

/** Inline text takes neither place nor scale from an animation, but one that
 * is started on it all the same wakes the page for every picture. */
const isInline = (el: Element) =>
  /^(a|span|b|strong|em|time)$/i.test(el.tagName) &&
  getComputedStyle(el).display === 'inline'

/** Has nothing of its own to draw or to cut: only a box around others. */
function isPlain(el: Element) {
  const s = getComputedStyle(el)
  return (
    /, 0\)$|transparent/.test(s.backgroundColor) &&
    s.backgroundImage === 'none' &&
    s.boxShadow === 'none' &&
    s.borderWidth === '0px' &&
    s.overflow === 'visible' &&
    s.opacity === '1' &&
    !/fixed|sticky/.test(s.position)
  )
}

/** What has to move, from the places before and now. Reads only. */
function findMoves(roots: Element[], from: Places, view: DOMRect) {
  const moves: Move[] = []
  // Cards are all alike: asked once for each kind.
  const plain = new Map<string, boolean>()
  /**
   * Whether it's cheaper to move what is in it than to move it and correct
   * what is in it: a card's cover and its texts, two moves instead of three.
   * `x`, `y` as in look(); `dx`, `dy`: how far away it starts itself.
   */
  const passesOn = (
    el: Element,
    x: number,
    y: number,
    dx: number,
    dy: number,
  ) => {
    // A table's cells: one move either way.
    if (el.childElementCount > 3 || el.hasAttribute('role')) return false
    let own = 0
    let corrected = 0
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (!(c instanceof Element)) {
        if (c.nodeType === Node.TEXT_NODE && c.nodeValue?.trim()) return false
        continue
      }
      const is = c.getBoundingClientRect()
      if (!is.width && !is.height) continue
      const was = from.get(c)?.box
      // One that wasn't there would stay behind, and so would inline text.
      if (!was || isInline(c)) return false
      const stretched =
        c.hasAttribute('data-stretch') &&
        (differs(was.width, is.width) || differs(was.height, is.height))
      const cx = was.left - is.left
      const cy = was.top - is.top
      if (stretched || differs(cx, x) || differs(cy, y)) own++
      if (stretched || differs(cx, dx) || differs(cy, dy)) corrected++
    }
    if (own > corrected + 1 || !own) return false
    const kind = el.className
    let is = plain.get(kind)
    if (is === undefined) {
      is = isPlain(el)
      plain.set(kind, is)
    }
    return is
  }
  /** `x`, `y`: how far away what it lies in starts. `cut`: the right edge of
   * the carousel it is in, before and now. */
  const look = (
    el: Element,
    x: number,
    y: number,
    cut?: { was: number; is: number },
  ) => {
    const is = el.getBoundingClientRect()
    const inside = (x: number, y: number, edge = cut) => {
      for (let c = el.firstElementChild; c; c = c.nextElementSibling)
        look(c, x, y, edge)
    }
    if (!is.width && !is.height) return inside(x, y)
    const place = from.get(el)
    if (!place || place.row !== (el as HTMLElement).dataset?.rowIndex) return
    const was = place.box
    // Nobody sees it go: out of view at both ends.
    if (
      Math.min(was.top, is.top) > view.bottom + HANGS ||
      Math.max(was.bottom, is.bottom) < view.top - HANGS
    )
      return
    if (
      cut &&
      el.getAttribute('role') === 'group' &&
      was.left > cut.was - 1 &&
      is.left > cut.is - 1
    ) {
      moves.push({ el, x: 0, y: 0, hidden: true })
      return
    }
    const sized = differs(was.width, is.width) || differs(was.height, is.height)
    if (sized && el.hasAttribute('data-stretch')) {
      // Scaled about its middle, so that is what has to get there.
      moves.push({
        el,
        x: was.left + was.width / 2 - is.left - is.width / 2 - x,
        y: was.top + was.height / 2 - is.top - is.height / 2 - y,
        scale: `${was.width / is.width} ${was.height / is.height}`,
      })
      return
    }
    let dx = was.left - is.left
    let dy = was.top - is.top
    if (is.height > view.height && !el.classList.contains('cp-frame')) {
      // The box of a long list: scrolled deep, its top is thousands of pixels
      // away. What is in it moves by itself.
      dx = x
      dy = y
    } else if (differs(dx, x) || differs(dy, y)) {
      if (
        sized &&
        !isWhole(el) &&
        !el.classList.contains('cp-frame') &&
        !el.classList.contains('cp-row') &&
        !el.classList.contains('cp-carousel-view') &&
        passesOn(el, x, y, dx, dy)
      )
        return inside(x, y)
      if (isInline(el)) return
      moves.push({ el, x: dx - x, y: dy - y })
    }
    if (isWhole(el) || (!sized && !padded(el))) return
    const isRow = el.classList.contains('cp-row')
    const colour = isRow ? getComputedStyle(el).backgroundColor : ''
    const lit = /, 0\)$/.test(colour) ? '' : colour
    if (el.classList.contains('cp-frame') || lit)
      moves.push({
        el,
        x: 0,
        y: 0,
        scale: `${was.width / is.width} ${was.height / is.height}`,
        frame: true,
        lit,
      })
    inside(
      dx,
      dy,
      el.classList.contains('cp-carousel-view')
        ? { was: was.right, is: is.right }
        : cut,
    )
  }
  for (const root of roots) look(root, 0, 0)
  return moves
}

/** The rows that lent their colour. */
let lent: HTMLElement[] = []
function lend(row: HTMLElement, colour: string) {
  row.style.setProperty('--cp-lit', colour)
  row.dataset.lit = ''
  lent.push(row)
}
function giveBack() {
  // Without the fade a row's colour has when the pointer comes and goes.
  for (const row of lent) row.style.transition = 'none'
  for (const row of lent) delete row.dataset.lit
  for (const row of lent) {
    getComputedStyle(row).backgroundColor
    row.style.transition = ''
    row.style.removeProperty('--cp-lit')
  }
  lent = []
}

function start(move: Move, ms: number) {
  const { el, x, y, scale, frame, lit, hidden } = move
  if (lit) lend(el as HTMLElement, lit)
  const time: KeyframeAnimationOptions = {
    duration: ms,
    easing: SETTLE,
    fill: 'backwards',
  }
  if (hidden) return el.animate({ opacity: [0, 0] }, time)
  if (frame)
    return el.animate({ scale: [scale as string, '1 1'] }, {
      ...time,
      pseudoElement: '::before',
    } as KeyframeAnimationOptions)
  return el.animate(
    {
      translate: [`${x}px ${y}px`, '0px 0px'],
      ...(scale && { scale: [scale, '1 1'] }),
    },
    time,
  )
}

// ---------------------------------------------------------------- gliding

/** Everything to its place, now. */
function stopGlide() {
  for (const a of glide.all) a.cancel()
  glide.all = []
  glide.part = 1
  giveBack()
  inset()?.removeAttribute('data-gliding')
}

/** CSS gives a transition that is turned round only the time for the way it
 * has come; the same here. */
function partLeft() {
  const p = glide.all[0]?.effect?.getComputedTiming().progress ?? 1
  return p * glide.part + 1 - glide.part
}

/** The page's right edge jumps; with `ms`, what is on it follows in time. */
function movePage(panel: boolean, ms: number) {
  const el = inset()
  if (!el || el.hasAttribute('data-panel') === panel) return
  const area = el.querySelector('#main-scroll-area')
  const page = area?.querySelector('.cp-page-in')
  // Behind the fullscreen player nobody sees it, and looking would cost.
  const seen =
    ms > 0 && area && page?.checkVisibility({ contentVisibilityAuto: true })
  // The page, and in Glass its scrollbar, which stands beside the panel.
  const roots =
    seen && page
      ? [page, ...area.querySelectorAll(':scope > [data-orientation]')]
      : []
  const view = seen ? area.getBoundingClientRect() : undefined
  const from = view && readPlaces(roots, view)
  const part = partLeft()
  stopGlide()

  const wider = panel ? -panelRoom() : panelRoom()
  for (const f of followers) f.before?.(wider)
  el.toggleAttribute('data-panel', panel)
  // What gets narrower is not cut off before it has left (index.css).
  el.toggleAttribute('data-gliding', Boolean(seen) && panel)
  flushSync(() => {
    for (const f of followers) f.after?.()
  })
  if (!from) return
  const moves = findMoves(roots, from, view)
  glide.all = moves.map((m) => start(m, ms * part))
  glide.part = part
}

/** Keeps the page's edge with the panel. Once, in the app's layout. */
export function usePageGlide() {
  useLayoutEffect(() => {
    movePage(usePanelMotion.getState().shown, 0)
    const off = usePanelMotion.subscribe((is, was) => {
      if (is.shown !== was.shown)
        movePage(
          is.shown,
          is.phase === 'opening'
            ? OPEN_MS
            : is.phase === 'closing'
              ? CLOSE_MS
              : 0,
        )
      if (is.phase === was.phase) return
      if (is.phase !== 'open' && is.phase !== 'closed') return
      stopGlide()
      for (const f of followers) f.rest?.()
    })
    // Every place is another one then.
    window.addEventListener('resize', stopGlide)
    return () => {
      off()
      window.removeEventListener('resize', stopGlide)
      stopGlide()
    }
  }, [])
}
