/**
 * Rimelight's themes (0.7.0): Glass (the default) and Liquid Glass. The 23
 * themes inherited from Aonsoku were removed; a saved one falls back to Glass.
 */
export enum Theme {
  Glass = 'glass',
  LiquidGlass = 'liquid-glass',
}

/** Not a theme: the class that turns on Tailwind's dark: variants. */
export const DARK_CLASS = 'dark'

export const isTheme = (value: unknown): value is Theme =>
  Object.values(Theme).includes(value as Theme)

export interface IThemeContext {
  theme: Theme
  setTheme: (theme: Theme) => void
}
