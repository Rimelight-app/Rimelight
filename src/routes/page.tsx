import { type ComponentType, type ReactNode, useEffect, useState } from 'react'

/**
 * A page in its own file, loaded when it is first opened; `meanwhile` shows
 * until it is there. Not React's lazy() and Suspense: since React 19 those
 * hold a page back until 300 ms after its stand-in came up, also when the
 * file is there after 20 ms.
 */
export function page(
  load: () => Promise<{ default: ComponentType }>,
  meanwhile: ReactNode = null,
) {
  let Ready: ComponentType | null = null
  let loading: Promise<void> | null = null

  const start = () => {
    loading ??= load()
      .then((file) => {
        Ready = file.default
      })
      .finally(() => {
        // After a failure the next visit tries again.
        loading = null
      })
    return loading
  }

  return function Page() {
    const [Shown, show] = useState(() => Ready)
    const [problem, setProblem] = useState<Error | null>(null)
    // Asked for at once, not after the stand-in is on the screen.
    if (!Ready) start().catch(() => undefined)

    useEffect(() => {
      if (Shown) return
      let here = true
      start().then(
        () => here && show(() => Ready),
        (error) => here && setProblem(new Error(String(error))),
      )
      return () => {
        here = false
      }
    }, [Shown])

    // For the route's error page.
    if (problem) throw problem
    return Shown ? <Shown /> : meanwhile
  }
}
