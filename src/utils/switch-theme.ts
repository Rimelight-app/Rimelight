import { flushSync } from 'react-dom'
import { motionReduced, watchMotion } from '@/app/hooks/use-reduced-motion'
import { useThemeStore } from '@/store/theme.store'
import { Theme } from '@/types/themeContext'

/** How long the old look takes to fade into the new one (liquid.css). */
export const THEME_FADE_MS = 240
let pending: ReturnType<typeof document.startViewTransition> | undefined

/**
 * Switches theme from Settings → Appearance with a cross-fade (follow-up 4):
 * the window as it looks now fades into the new theme — background, glass
 * pieces and layout — instead of jumping, with no half-drawn frame in between
 * (the browser keeps showing the old picture until the new one is complete).
 * Everything else stays: the song keeps playing, Settings stays where it was.
 * With Reduce effects or the system's reduce-motion setting it switches at
 * once.
 */
export function switchTheme(theme: Theme) {
  const root = document.documentElement
  if (pending) {
    pending.skipTransition()
    pending = undefined
    root.classList.remove('cp-theme-switching')
  }
  if (useThemeStore.getState().theme === theme) return
  const apply = () => flushSync(() => useThemeStore.getState().setTheme(theme))
  if (motionReduced() || typeof document.startViewTransition !== 'function') {
    apply()
    return
  }
  root.classList.add('cp-theme-switching')
  const transition = document.startViewTransition(() => {
    if (pending === transition) apply()
  })
  pending = transition
  const stop = watchMotion(() => {
    if (motionReduced()) transition.skipTransition()
  })
  const finish = () => {
    stop()
    if (pending !== transition) return
    pending = undefined
    root.classList.remove('cp-theme-switching')
  }
  transition.finished.then(finish, finish)
}
