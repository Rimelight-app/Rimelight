import type { CarouselApi } from '@/app/components/ui/carousel'
import { motionReduced } from '@/app/hooks/use-reduced-motion'
import { carouselTurn } from '@/design/tokens'
import { usePlayerStore } from '@/store/player.store'

/**
 * The turns of Home's big carousel that its timer makes (0.8.2). Embla moves a
 * carousel with a script that places it anew for every picture, about two
 * seconds each time. For the timer's turns it goes to the next song in one
 * step, and one animation of the browser slides the picture there from where
 * it was drawn, with Embla's own motion. Arrows and dragging stay Embla's: in
 * the middle of a turn it goes on from where the picture is, as fast as it is.
 *
 * The animation uses the property `translate`; Embla's place is `transform`.
 */
type Embla = NonNullable<CarouselApi>

/** Says to the carousel that such a turn is running (ui/carousel.tsx). */
export const TURN = 'carousel-turn'

/**
 * Embla's motion worked out beforehand: the share of the way that is behind it
 * after every step. `speed`: how fast it already is, in shares per step.
 */
export function turnCurve(speed = 0) {
  const { part, friction, stepMs } = carouselTurn
  const at = [0]
  let place = 0
  let now = speed
  // Below a third of a pixel on a wide screen. It always gets there.
  while (Math.abs(1 - place) > 0.0002 || Math.abs(now) > 0.0002) {
    now = (now + (1 - place) / part) * friction
    place += now
    at.push(place)
  }
  at[at.length - 1] = 1
  return { at, ms: (at.length - 1) * stepMs }
}

interface Turn {
  slide: Animation
  /** From its place when it began, pixels. */
  from: number
  at: number[]
  /** Slides that stand on the other side of the first one meanwhile. */
  moved: HTMLElement[]
}

export function smoothTurns(api: Embla) {
  let turn: Turn | null = null
  /** Embla itself is moving it: where it was drawn last, and how fast. */
  let moving: { at: number; speed: number } | null = null

  function end() {
    const was = turn
    turn = null
    if (!was) return
    was.slide.onfinish = null
    was.slide.cancel()
    for (const el of was.moved) el.style.translate = ''
  }

  const scrolled = () => {
    const { scrollBody, offsetLocation } = api.internalEngine()
    // Without a duration it is a jump or a hand, not a motion of its own.
    if (scrollBody.duration())
      moving = { at: offsetLocation.get(), speed: scrollBody.velocity() }
  }
  const settled = () => {
    moving = null
  }
  /** Measured again: Embla has put it where it belongs. */
  const again = () => {
    moving = null
    end()
  }

  /** The timer has turned it: it stands at the next song already. */
  function begin() {
    end()
    const was = moving
    moving = null
    if (motionReduced()) return
    const e = api.internalEngine()
    const old = e.indexPrevious.get()
    let from = (was?.at ?? e.scrollSnaps[old]) - e.location.get()
    const moved: HTMLElement[] = []
    // From the last one on to the first: the last ones wait on its left.
    if (e.options.loop && from < 0) {
      from += e.limit.length
      for (const el of api.slideNodes().slice(Math.max(1, old - 1), old + 1)) {
        el.style.translate = `${-e.limit.length}px`
        moved.push(el)
      }
    }
    if (Math.abs(from) < 0.5) {
      for (const el of moved) el.style.translate = ''
      return
    }
    const { at, ms } = turnCurve(was ? was.speed / -from : 0)
    const slide = api.containerNode().animate(
      { translate: [`${from}px`, '0px'] },
      {
        id: TURN,
        duration: ms,
        easing: `linear(${at.map((x) => x.toFixed(4)).join(', ')})`,
      },
    )
    // Embla's first picture has the first step behind it.
    slide.currentTime = carouselTurn.stepMs
    slide.onfinish = end
    turn = { slide, from, at, moved }
  }

  /**
   * Embla goes on from where the picture is. `on`: it has a new aim already
   * and starts with the speed of the turn; otherwise a hand is holding it.
   */
  function takeOver(on: boolean) {
    if (!turn) return
    const { slide, from, at } = turn
    const drawn = getComputedStyle(api.containerNode()).translate
    const step = Math.floor(
      Number(slide.currentTime ?? 0) / carouselTurn.stepMs,
    )
    const speed = -from * ((at[step + 1] ?? 1) - (at[step] ?? 1))
    end()
    const e = api.internalEngine()
    const places = [e.location, e.previousLocation, e.offsetLocation]
    for (const p of places) p.add(Number.parseFloat(drawn) || 0)
    if (e.options.loop) {
      // Left of the first one is after the last one.
      if (e.location.get() > e.limit.max)
        for (const p of [...places, e.target]) p.add(-e.limit.length)
      e.slideLooper.loop()
    }
    e.translate.to(e.offsetLocation.get())
    const left = e.target.get() - e.location.get()
    if (!on || !left || !speed) return
    // One step of its own that ends with this speed, and back to the place.
    const body = e.scrollBody
    // biome-ignore lint/correctness/useHookAtTopLevel: Embla's, not React's
    body.useFriction(1).useDuration(left / speed)
    body.seek()
    e.location.set(e.previousLocation)
    // biome-ignore lint/correctness/useHookAtTopLevel: Embla's, not React's
    body.useBaseFriction().useBaseDuration()
  }
  const selected = () => takeOver(true)
  /** Before Embla's own listener: it starts from where it thinks it is. */
  const pressed = (event: MouseEvent | TouchEvent) => {
    if (!('button' in event) || event.button === 0) takeOver(false)
  }

  // ---- behind the fullscreen player nobody sees it turn

  let goOn = false
  const covered = () => usePlayerStore.getState().fullscreen.isFullscreen
  const rest = () => {
    const { autoplay } = api.plugins()
    if (!covered() || !autoplay?.isPlaying()) return
    goOn = true
    autoplay.stop()
  }
  // Also when it starts there: Home opened, or the window has another size. It
  // is running only after it has said so.
  const started = () => queueMicrotask(rest)
  rest()
  const unwatch = usePlayerStore.subscribe(covered, (is) => {
    if (is) return rest()
    if (goOn) api.plugins().autoplay?.play()
    goOn = false
  })

  const root = api.rootNode()
  root.addEventListener('mousedown', pressed, true)
  root.addEventListener('touchstart', pressed, true)
  api
    .on('scroll', scrolled)
    .on('settle', settled)
    .on('autoplay:select', begin)
    .on('autoplay:play', started)
    .on('select', selected)
    // The keyboard goes to a slide: that one is there at once.
    .on('slideFocusStart', end)
    .on('reInit', again)
  return () => {
    end()
    unwatch()
    root.removeEventListener('mousedown', pressed, true)
    root.removeEventListener('touchstart', pressed, true)
    api
      .off('scroll', scrolled)
      .off('settle', settled)
      .off('autoplay:select', begin)
      .off('autoplay:play', started)
      .off('select', selected)
      .off('slideFocusStart', end)
      .off('reInit', again)
  }
}
