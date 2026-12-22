import { useCallback, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { recallState, rememberState } from '@/utils/view-memory'

/**
 * useState that comes back with Back and Forward (0.7.5): kept per history
 * entry and account for this session. For a table's order, filter and page.
 */
export function useEntryState<T>(view: string, initial: T) {
  const { key } = useLocation()
  const [value, setValue] = useState<T>(
    () => recallState<T>(view, key) ?? initial,
  )
  const set = useCallback(
    (next: T | ((now: T) => T)) =>
      setValue((now) => {
        const v = next instanceof Function ? next(now) : next
        rememberState(view, key, v)
        return v
      }),
    [view, key],
  )
  return [value, set] as const
}
