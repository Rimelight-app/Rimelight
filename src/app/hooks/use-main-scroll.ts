import { useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { scrolledTo } from '@/utils/scroll-top'
import { getMainScrollElement, scrollPageToTop } from '@/utils/scrollPageToTop'
import {
  recallEntry,
  rememberEntry,
  takeScrollClaim,
} from '@/utils/view-memory'

const VIEW = 'page'
/** How long a page may take to grow back to where it was left. */
const WAIT_MS = 3000

/**
 * Where each page of the history was scrolled to, and what had the keyboard
 * (0.7.5). Back and Forward put both back before the page is drawn when its
 * content is there already, or as soon as it has grown long enough; the first
 * scroll of the user's own ends the wait. A new page starts at its top. Lists
 * that find their place by record (grid-view-wrapper.tsx, data-table-list.tsx)
 * do it themselves and claim it.
 */
export function useMainScroll() {
  const { pathname, key, state } = useLocation()
  const type = useNavigationType()

  // Once per page, not per filter of it.
  useLayoutEffect(() => {
    if (pathname && !takeScrollClaim(pathname)) scrollPageToTop()
  }, [pathname])

  // biome-ignore lint/correctness/useExhaustiveDependencies: once per history entry
  useLayoutEffect(() => {
    const el = getMainScrollElement()
    if (!el) return
    const cleanups: (() => void)[] = []
    // A new filter of the same page starts at its top. Not sooner: moving the
    // old list first would be remembered as the place it was left at.
    if (state?.fromTop && type !== 'POP') el.scrollTop = 0
    const back = type === 'POP' ? recallEntry(VIEW, key) : undefined
    let restoring = false

    if (back && el.scrollTop === 0) {
      const content = el.firstElementChild
      const place = () => {
        const reachable = el.scrollHeight - el.clientHeight >= back.top - 1
        if (back.top > 0 && reachable) el.scrollTop = back.top
        const target = back.focus
          ? el.querySelector<HTMLElement>(back.focus)
          : null
        const free = document.activeElement === document.body
        if (target && free) target.focus({ preventScroll: true })
        return (back.top <= 0 || reachable) && (!back.focus || Boolean(target))
      }
      restoring = !place()
      if (restoring && content) {
        const stop = () => {
          restoring = false
          ro.disconnect()
          window.clearTimeout(timer)
          el.removeEventListener('wheel', stop)
          el.removeEventListener('pointerdown', stop)
          window.removeEventListener('keydown', stop)
        }
        const ro = new ResizeObserver(() => {
          if (place()) stop()
        })
        const timer = window.setTimeout(stop, WAIT_MS)
        ro.observe(content)
        el.addEventListener('wheel', stop, { passive: true })
        el.addEventListener('pointerdown', stop)
        window.addEventListener('keydown', stop)
        cleanups.push(stop)
      }
    }

    const spot = {
      top: back?.top ?? 0,
      keys: [],
      offset: 0,
      focus: back?.focus,
    }
    const save = (top: number) => {
      if (restoring) return
      spot.top = top
      rememberEntry(VIEW, key, { ...spot })
    }
    const scrolled = () => save(scrolledTo(el))
    const focused = (e: Event) => {
      const link = (e.target as HTMLElement).closest?.('a[href]')
      const href = link?.getAttribute('href')
      if (!href) return
      spot.focus = `a[href="${CSS.escape(href)}"]`
      save(el.scrollTop)
    }
    el.addEventListener('scroll', scrolled, { passive: true })
    el.addEventListener('focusin', focused)
    el.addEventListener('click', focused, true)
    return () => {
      el.removeEventListener('scroll', scrolled)
      el.removeEventListener('focusin', focused)
      el.removeEventListener('click', focused, true)
      for (const off of cleanups) off()
    }
  }, [key])
}
