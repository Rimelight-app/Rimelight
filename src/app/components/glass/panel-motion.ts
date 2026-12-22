import { create } from 'zustand'
import {
  CLOSED,
  type PanelEvent,
  type PanelState,
  panelStep,
} from './panel-motion-rules'

/**
 * The right-hand panel's slide (0.7.1, a state machine since 0.7.5). Opening
 * first prepares the panel where it can't be seen — its Lyrics or Queue
 * content rendered and, in Liquid Glass, its lens attached — and starts the
 * slide (and the page's narrowing with it) two frames later, so the slide's
 * first frames don't also carry that work. Closing, and reopening the same
 * tab while it still slides out, start at once.
 */
export const usePanelMotion = create<PanelState>()(() => CLOSED)

export const panelEvent = (event: PanelEvent) => {
  const now = usePanelMotion.getState()
  const next = panelStep(now, event)
  if (next !== now) usePanelMotion.setState(next, true)
  return next
}

/** The element whose padding narrows the page: .lg-page in Liquid Glass. */
const pageInset = () =>
  document.querySelector<HTMLElement>('.lg-page') ??
  document.querySelector('main')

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

/**
 * Calls `done` once the slide that is running now is over: the panel has
 * arrived and the page's edge has stopped moving. A transition that was
 * replaced (a reversal) also ends the wait; the caller's generation decides
 * whether that still matters. Bounded, in case the browser never reports the
 * end (a hidden window). Returns the cancel.
 */
export function whenSlideEnds(
  panel: HTMLElement,
  fallbackMs: number,
  done: () => void,
) {
  const { all } = slideTransitions(panel)
  let waiting = true
  let timer = 0
  const finish = () => {
    if (!waiting) return
    waiting = false
    window.clearTimeout(timer)
    done()
  }
  if (!all.length) finish()
  else {
    const ends = all.map((a) => {
      const end = Number(a.effect?.getComputedTiming().endTime)
      return Number.isFinite(end) ? end : fallbackMs
    })
    timer = window.setTimeout(finish, Math.max(...ends) + 50)
    Promise.allSettled(all.map((a) => a.finished)).then(finish)
  }
  return () => {
    waiting = false
    window.clearTimeout(timer)
  }
}
