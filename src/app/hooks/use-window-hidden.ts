import { useSyncExternalStore } from 'react'

const watch = (change: () => void) => {
  document.addEventListener('visibilitychange', change)
  return () => document.removeEventListener('visibilitychange', change)
}
const isHidden = () => document.visibilityState === 'hidden'

/**
 * Minimized, in the tray or covered by other windows. Back again, what
 * depends on it is drawn before the first picture is shown.
 */
export const useWindowHidden = () => useSyncExternalStore(watch, isHidden)
