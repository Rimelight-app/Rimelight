import { titleBar } from '@/design/tokens'
import { isTheme, Theme } from '@/types/themeContext'
import { isDesktop } from './desktop'
import { hslToHex, hslToHsla } from './hsl'

export function setDesktopTitleBarColors(transparent = false) {
  if (!isDesktop()) return

  let { color, symbolColor: symbol } = titleBar

  const root = window.document.documentElement
  const styles = getComputedStyle(root)

  if (!transparent) {
    symbol = hslToHsla(styles.getPropertyValue('--foreground').trim())
    color = hslToHsla(styles.getPropertyValue('--background').trim())
  }

  const bgColor = hslToHex(styles.getPropertyValue('--background').trim())

  window.api.setTitleBarOverlayColors({
    color,
    symbol,
    bgColor,
  })
}

export function getValidThemeFromEnv(): Theme | null {
  const { APP_THEME } = window

  if (isTheme(APP_THEME)) return APP_THEME

  return null
}
