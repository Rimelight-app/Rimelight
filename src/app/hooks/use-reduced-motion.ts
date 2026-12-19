import { useSyncExternalStore } from 'react'
import { useEffectsStore } from '@/store/effects.store'

const media = window.matchMedia('(prefers-reduced-motion: reduce)')
const snapshot = () => media.matches || useEffectsStore.getState().reduceEffects

export function watchMotion(change: () => void) {
  media.addEventListener('change', change)
  const unsubscribe = useEffectsStore.subscribe(change)
  return () => {
    media.removeEventListener('change', change)
    unsubscribe()
  }
}

export const motionReduced = snapshot
export function useReducedMotion() {
  return useSyncExternalStore(watchMotion, snapshot)
}
