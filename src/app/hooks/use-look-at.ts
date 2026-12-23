import { useEffect } from 'react'
import { lookAt, type Shown } from '@/library'

/** Checks what this page shows from the library, behind the page. */
export function useLookAt(page: Shown['page'], id = '', everyMs = 0) {
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible')
        lookAt({ page, id } as Shown)
    }
    look()
    if (!everyMs) return
    const timer = window.setInterval(look, everyMs)
    return () => window.clearInterval(timer)
  }, [page, id, everyMs])
}
