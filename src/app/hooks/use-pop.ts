import { useLayoutEffect, useRef, useState } from 'react'
import { times } from '@/design/tokens'
import { motionReduced } from './use-reduced-motion'

/** Only the item that started a successful request gets feedback. */
export function usePop(id?: string) {
  const [popping, setPopping] = useState(false)
  const generation = useRef(0)
  const timer = useRef<number>(undefined)
  useLayoutEffect(() => {
    if (!id) return
    setPopping(false)
    return () => {
      generation.current++
      window.clearTimeout(timer.current)
    }
  }, [id])
  const trigger = async (result: Promise<boolean>, adding: boolean) => {
    const token = ++generation.current
    window.clearTimeout(timer.current)
    setPopping(false)
    const ok = await result
    if (!ok || token !== generation.current) return false
    if (adding && !motionReduced()) {
      setPopping(true)
      timer.current = window.setTimeout(() => setPopping(false), times.pop)
    }
    return true
  }
  return { popping, trigger }
}
