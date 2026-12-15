import { flushSync } from 'react-dom'
import { useEffectsStore } from '@/store/effects.store'
import { useThemeStore } from '@/store/theme.store'
import { Theme } from '@/types/themeContext'

/** How long the old look takes to fade into the new one (liquid.css). */
export const THEME_FADE_MS = 320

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
  if (useThemeStore.getState().theme === theme) return
  const apply = () => flushSync(() => useThemeStore.getState().setTheme(theme))
  const reduce =
    useEffectsStore.getState().reduceEffects ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduce || typeof document.startViewTransition !== 'function') {
    apply()
    return
  }
  const root = document.documentElement
  root.classList.add('cp-theme-switching')
  const transition = document.startViewTransition(apply)
  transition.finished.finally(() => root.classList.remove('cp-theme-switching'))
}
