import { motionReduced } from '@/app/hooks/use-reduced-motion'
import { curve, white } from '@/design/tokens'
import { type LrcWord, wordCues, wordFadeMs } from '@/service/lyrics-words'

/**
 * How the words of the current lyrics line light up (0.8.3). A word fades from
 * dim to bright where it stands. What a word is in the end is always written
 * on the page (`data-sung`, index.css); a fade lies on top of that, and nothing
 * is left of it when it is over.
 *
 * It is the letters' colour that fades, never their opacity. An opacity that
 * is animated gives the word a layer of its own, and with it everything that is
 * drawn behind it, the lines below, too. On another layer letters are rounded
 * to other pixels: with every word, half the lyrics jumped by up to a pixel and
 * back (all of 0.8.2; e2e-lyrics-still.mjs films it).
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

/** How strong a word's white is now. */
const strengthOf = (el: Element) => {
  const [, , , a] = getComputedStyle(el).color.match(/[\d.]+/g) ?? []
  return a === undefined ? 1 : Number(a)
}
const colour = (strength: number) => ({ color: white(strength) })
const sing = (el: Element, on: boolean) => el.toggleAttribute('data-sung', on)

/** To bright from where it is now; `since` ms of the way are over already. */
function brighten(el: Element, duration: number, since = 0) {
  if (since >= duration || motionReduced()) stop(el)
  else {
    fade(el, [colour(strengthOf(el)), colour(1)], duration, curve('out'), since)
  }
  sing(el, true)
}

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
    /**
     * `line` has just become the current one: its words come from the strength
     * it had until now (`from`), the sung ones up to bright, the others evenly
     * to dim, as long as the line takes to grow. The line itself is at full
     * strength at once then (smooth-lyrics.tsx): two fades, one times the
     * other, on two threads would flicker.
     */
    comeWith(line: Element, from: number) {
      const grows = line
        .getAnimations()
        .find(
          (a) =>
            a instanceof CSSTransition && a.transitionProperty === 'transform',
        )
      // It is there already (a seek in the line, the window is back), or
      // nothing fades (less motion).
      if (!grows || motionReduced()) return
      const duration = Number(grows.effect?.getComputedTiming().duration)
      const to = els.map(strengthOf)
      for (const [i, el] of els.entries())
        fade(el, [colour(from), colour(to[i])], duration, curve('settle'))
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
