import { motionReduced } from '@/app/hooks/use-reduced-motion'
import { curve } from '@/design/tokens'
import { type LrcWord, wordCues, wordFadeMs } from '@/service/lyrics-words'

/**
 * How the words of the current lyrics line light up (0.8.3). A word fades from
 * dim to bright where it stands: only its opacity changes, so nothing is
 * measured, laid out or moved. What a word is in the end is always written on
 * the page (`data-sung`, index.css); a fade lies on top of that, and nothing
 * is left of it when it is over.
 */

/** What is on its way, for each word. */
const fades = new WeakMap<Element, Animation>()

function stop(el: Element) {
  fades.get(el)?.cancel()
  fades.delete(el)
}

function fade(
  el: Element,
  frames: Keyframe[],
  duration: number,
  easing: string,
  since = 0,
) {
  stop(el)
  const way = el.animate(frames, { duration, easing })
  way.currentTime = since
  way.onfinish = () => {
    if (fades.get(el) === way) fades.delete(el)
  }
  fades.set(el, way)
}

const opacityOf = (el: Element) => Number(getComputedStyle(el).opacity)
const sing = (el: Element, on: boolean) => el.toggleAttribute('data-sung', on)

/** To bright from where it is now; `since` ms of the way are over already. */
function brighten(el: Element, duration: number, since = 0) {
  if (since >= duration || motionReduced()) stop(el)
  else {
    const now = { opacity: opacityOf(el) }
    fade(el, [now, { opacity: 1 }], duration, curve('out'), since)
  }
  sing(el, true)
}

/** So many steps that nobody can tell them from the curve itself. */
const STEPS = 24

/**
 * A line that becomes the current one fades from `line` to 1 and takes its
 * words along. A word still to come runs against that, so that what the eye
 * gets, one times the other, goes evenly from `line` to `dim`.
 */
const against = (line: number, dim: number) =>
  Array.from({ length: STEPS + 1 }, (_, i) => {
    const e = i / STEPS
    return { opacity: (line + (dim - line) * e) / (line + (1 - line) * e) }
  })

/** The words in `box`, one element each. `until`: the next line begins (ms). */
export function lightWords(
  box: HTMLElement,
  words: readonly LrcWord[],
  until: number,
) {
  const cues = wordCues(words, until)
  const els = [...box.children]
  /** So many of the cues are lit; -1: the line has just come. */
  let lit = -1

  return {
    /**
     * The song is at `ms`: lights the words up to there and says when the next
     * one begins. After a jump they are right at once; only a word that has
     * just begun is on its way.
     */
    at(ms: number, rate: number) {
      if (lit < 0) {
        // What is sung already when the line comes is lit with the line.
        for (const el of els) stop(el)
        for (const { index, time } of cues) sing(els[index], time <= ms)
        lit = cues.filter((c) => c.time <= ms).length
      }
      const speed = rate > 0 ? rate : 1
      for (; lit < cues.length && cues[lit].time <= ms; lit++) {
        const { index, time, gap } = cues[lit]
        brighten(els[index], wordFadeMs(gap / speed), (ms - time) / speed)
      }
      for (; lit > 0 && cues[lit - 1].time > ms; lit--) {
        const el = els[cues[lit - 1].index]
        stop(el)
        sing(el, false)
      }
      return cues[lit]?.time
    },
    /** `line` has just begun to fade in: its words come evenly with it. */
    comeWith(line: Element) {
      const coming = els.filter((el) => !el.hasAttribute('data-sung'))
      if (!coming.length) return
      const its = line
        .getAnimations()
        .find(
          (a) =>
            a instanceof CSSTransition && a.transitionProperty === 'opacity',
        )?.effect as KeyframeEffect | undefined
      const from = Number(its?.getKeyframes()[0].opacity)
      const duration = Number(its?.getComputedTiming().duration)
      // It is there already (a seek in the line, the window is back), or
      // nothing fades (less motion).
      if (!(from < 1) || !(duration > 0)) return
      const frames = against(from, opacityOf(coming[0]))
      for (const el of coming) fade(el, frames, duration, curve('settle'))
    },
    /** The line has been left: what is dim comes up while the line goes down. */
    leave(ms: number) {
      for (const el of els) if (!el.hasAttribute('data-sung')) brighten(el, ms)
    },
    /** Less motion from now on: every word is where it was going. */
    settle() {
      if (motionReduced()) for (const el of els) stop(el)
    },
  }
}
