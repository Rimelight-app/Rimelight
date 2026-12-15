import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Closes a confirmation window when the app goes to another page (0.7.0):
 * the confirmations live outside the pages, so they used to stay on screen.
 */
export function useCloseOnNavigate(open: boolean, close: () => void) {
  const { pathname, search } = useLocation()
  const where = `${pathname}${search}`
  const openedAt = useRef<string | null>(null)
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!open) {
      openedAt.current = null
      return
    }
    if (openedAt.current === null) openedAt.current = where
    else if (openedAt.current !== where) closeRef.current()
  }, [open, where])
}
