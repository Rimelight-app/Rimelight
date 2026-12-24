import { forwardRef, type Ref, useLayoutEffect, useRef } from 'react'

type Handlers = Record<string, unknown>

const setRef = (ref: Ref<HTMLElement>, el: HTMLElement | null) => {
  if (typeof ref === 'function') ref(el)
  else if (ref) (ref as { current: HTMLElement | null }).current = el
}

/**
 * Stands in for an element that is already in the page, as the trigger of one
 * tooltip or menu that a whole list shares: `<Trigger asChild><StandIn el={…}
 * /></Trigger>`. Every row used to bring its own tooltips and menus, about
 * twenty components for each, and all of them were made anew with every row
 * that scrolled into view.
 *
 * It hands the trigger the real element, and the element the trigger's
 * attributes and events, for as long as it stands there.
 */
export const StandIn = forwardRef<
  HTMLElement,
  { el: HTMLElement; events?: string[]; onStand?: (h: Handlers) => void }
>(({ el, events = [], onStand, ...given }, ref) => {
  const handlers = useRef<Handlers>({})
  handlers.current = given

  // biome-ignore lint/correctness/useExhaustiveDependencies: the events and what to do first belong to the element
  useLayoutEffect(() => {
    setRef(ref, el)
    const listen = events.map((name) => {
      const run = (e: Event) =>
        (handlers.current[name] as ((e: Event) => void) | undefined)?.(e)
      const type = name.slice(2).toLowerCase()
      el.addEventListener(type, run)
      return () => el.removeEventListener(type, run)
    })
    onStand?.(handlers.current)
    return () => {
      for (const stop of listen) stop()
      setRef(ref, null)
    }
  }, [el, ref])

  // What it says about itself to screen readers, and back afterwards.
  const said = Object.entries(given)
    .filter(([k]) => k === 'id' || k === 'data-state' || k.startsWith('aria-'))
    .map(([k, v]) => [k, v === undefined ? null : String(v)] as const)
  const key = JSON.stringify(said)
  useLayoutEffect(() => {
    const attributes = JSON.parse(key) as [string, string | null][]
    const before = attributes.map(([k]) => [k, el.getAttribute(k)] as const)
    const put = (list: (readonly [string, string | null])[]) => {
      for (const [k, v] of list)
        if (v === null) el.removeAttribute(k)
        else el.setAttribute(k, v)
    }
    put(attributes)
    return () => put(before)
  }, [el, key])

  return null
})
StandIn.displayName = 'StandIn'
