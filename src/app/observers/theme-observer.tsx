import { useLayoutEffect } from 'react'
import { useLiquidMode } from '@/app/components/liquid/use-glass'
import { useTheme } from '@/store/theme.store'
import { DARK_CLASS, Theme } from '@/types/themeContext'
import { setDesktopTitleBarColors } from '@/utils/theme'

export const appThemes: Theme[] = Object.values(Theme)

export function ThemeObserver() {
  const { theme } = useTheme()
  const liquid = useLiquidMode()

  useLayoutEffect(() => {
    const root = window.document.documentElement

    root.classList.remove(...appThemes, DARK_CLASS)
    root.classList.add(theme)
    // Both themes are dark, so dark: variants must apply too.
    root.classList.add(DARK_CLASS)
    // Liquid Glass (0.7.0) starts from Glass's colours and adds its own
    // layout and material on top (liquid.css): .liquid-glass.glass.dark.
    if (theme === Theme.LiquidGlass) root.classList.add(Theme.Glass)

    setDesktopTitleBarColors(
      theme === Theme.Glass || theme === Theme.LiquidGlass,
    )
  }, [theme])

  // Plain frosted glass instead of bending: Reduce effects, or no GPU.
  useLayoutEffect(() => {
    const root = window.document.documentElement
    root.classList.toggle('lg-full', liquid === 'full')
    root.classList.toggle('lg-frosted', liquid === 'frosted')
  }, [liquid])

  return null
}
