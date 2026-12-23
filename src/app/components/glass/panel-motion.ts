import { create } from 'zustand'
import {
  CLOSED,
  type PanelEvent,
  type PanelState,
  panelStep,
} from './panel-motion-rules'

/**
 * The right-hand panel's slide (0.7.1, a state machine since 0.7.5). Opening
 * first prepares the panel where it can't be seen: its Lyrics or Queue
 * content rendered and, in Liquid Glass, its lens attached. The slide (and
 * the page's narrowing with it) starts in the next frame if both are there,
 * or one later if not. Nothing moves before that frame is drawn, so what it
 * carries can't be seen as a stutter. Closing, and reopening the same tab
 * while it still slides out, start at once.
 */
export const usePanelMotion = create<PanelState>()(() => CLOSED)

export const panelEvent = (event: PanelEvent) => {
  const now = usePanelMotion.getState()
  const next = panelStep(now, event)
  if (next !== now) usePanelMotion.setState(next, true)
  return next
}

/** Its content is in the page and, in Liquid Glass, so is its lens. */
export const panelReady = (panel: HTMLElement | null) =>
  Boolean(
    panel?.querySelector('[data-row-index], [data-testid=lyrics-column]') &&
      (!panel.classList.contains('lg-side-panel') || panel.dataset.lens),
  )

/** The element whose padding narrows the page: .lg-page in Liquid Glass, the
    window's frame around it in Glass (app/layout/shell.tsx). */
const pageInset = () =>
  document.querySelector<HTMLElement>('.lg-page') ??
  document.querySelector<HTMLElement>('[data-slot=page-inset]')

/** The slide's running CSS transitions: the panel's own and the page's. */
export function slideTransitions(panel: HTMLElement) {
  const running = (el: HTMLElement | null, property: string) =>
    (el?.getAnimations() ?? []).filter(
      (a): a is CSSTransition =>
        a instanceof CSSTransition &&
        a.transitionProperty.startsWith(property) &&
        a.playState !== 'finished',
    )
  return {
    panel: running(panel, 'transform'),
    all: [...running(panel, ''), ...running(pageInset(), 'padding')],
  }
}

/** Longest wait past a slide's own length (a hidden window, a stalled one). */
const MOST_LATE_MS = 1200

/**
 * Calls `done` once the slide that is running now is over: the panel has
 * arrived and the page's edge has stopped moving. Asked of the browser again
 * each time it reports an end: under load Chromium can end a transition once
 * at 0 ms and start it again, and one frame of moving glass would show. A
 * transition that was replaced (a reversal) also ends the wait; the caller's
 * generation decides whether that still matters. Returns the cancel.
 */
export function whenSlideEnds(
  panel: HTMLElement,
  slideMs: number,
  done: () => void,
) {
  const latest = performance.now() + slideMs + MOST_LATE_MS
  let waiting = true
  let timer = 0
  let turn = 0
  const look = () => {
    if (!waiting) return
    window.clearTimeout(timer)
    const { all } = slideTransitions(panel)
    if (!all.length || performance.now() >= latest) {
      waiting = false
      done()
      return
    }
    const mine = ++turn
    const again = () => {
      if (mine === turn) look()
    }
    timer = window.setTimeout(again, slideMs + 50)
    Promise.allSettled(all.map((a) => a.finished)).then(again)
  }
  look()
  return () => {
    waiting = false
    window.clearTimeout(timer)
  }
}
