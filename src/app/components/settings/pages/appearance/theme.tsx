import clsx from 'clsx'
import { Check, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useGpuStore, useLiquidMode } from '@/app/components/liquid/use-glass'
import {
  Content,
  ContentSeparator,
  Header,
  HeaderDescription,
  HeaderTitle,
  Root,
} from '@/app/components/settings/section'
import { useEffectsStore } from '@/store/effects.store'
import { useTheme } from '@/store/theme.store'
import { Theme } from '@/types/themeContext'
import { switchTheme } from '@/utils/switch-theme'

const { APP_HIDE_THEMES } = window

/** Rimelight's own themes, picked in Settings → Appearance (0.7.0). */
const RIMELIGHT_THEMES = [Theme.Glass, Theme.LiquidGlass] as const

/** Theme names are names, the same in every language. */
export const themeName = (theme: Theme) =>
  theme === Theme.LiquidGlass ? 'Liquid Glass' : 'Glass'

/**
 * Theme picker at the top of Settings → Appearance: a preview tile for each
 * Rimelight theme. Switching takes effect at once (no restart). Liquid Glass
 * says so when it shows plain frosted glass instead of bending.
 */
export function ThemeSettings() {
  const { t } = useTranslation()
  const { theme: currentTheme } = useTheme()
  const mode = useLiquidMode()
  const gpu = useGpuStore((s) => s.gpu)
  const reduceEffects = useEffectsStore((s) => s.reduceEffects)

  if (APP_HIDE_THEMES) return null

  // Only Rimelight's own two themes here (Hristo, 15 Dec 2026).
  const themes: Theme[] = [...RIMELIGHT_THEMES]

  const note =
    mode === 'frosted'
      ? gpu === false
        ? t('rimelight.liquidGlass.noGpu')
        : reduceEffects
          ? t('rimelight.liquidGlass.reduced')
          : null
      : null

  return (
    <Root>
      <Header>
        <HeaderTitle>{t('theme.label')}</HeaderTitle>
        <HeaderDescription>
          {t('rimelight.liquidGlass.pickerDescription')}
        </HeaderDescription>
      </Header>
      <Content className="py-3">
        <div
          role="radiogroup"
          aria-label={t('theme.label')}
          className="grid grid-cols-2 gap-3"
        >
          {themes.map((theme) => {
            const isActive = theme === currentTheme
            return (
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={isActive}
                data-testid={`theme-tile-${theme}`}
                onClick={() => switchTheme(theme)}
                className={clsx(
                  'group rounded-[16px] p-1.5 text-left outline-none transition-colors',
                  'focus-visible:ring-2 focus-visible:ring-white/70',
                  isActive ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]',
                )}
              >
                <ThemePreview theme={theme} />
                <ThemeTitle theme={theme} isActive={isActive} />
              </button>
            )
          })}
        </div>
        {note && (
          <p
            data-testid="liquid-glass-note"
            className="mt-3 px-1 text-xs leading-snug text-muted-foreground"
          >
            {note}
          </p>
        )}
      </Content>
      <ContentSeparator />
    </Root>
  )
}

/** A small drawing of each Rimelight theme. */
function ThemePreview({ theme }: { theme: Theme }) {
  if (theme === Theme.Glass)
    return (
      <div className="cp-theme-tile cp-theme-tile-glass" aria-hidden>
        <span className="tile-rail" />
        <span className="tile-hero" />
        <span className="tile-row" />
        <span className="tile-row" />
        <span className="tile-player" />
      </div>
    )
  if (theme === Theme.LiquidGlass)
    return (
      <div className="cp-theme-tile cp-theme-tile-liquid" aria-hidden>
        <span className="tile-cover" />
        <span className="tile-cover tile-cover-2" />
        <span className="tile-cover tile-cover-3" />
        <span className="tile-tabs" />
        <span className="tile-rail" />
        <span className="tile-player" />
      </div>
    )
  return null
}

type ThemeTitleProps = {
  isActive: boolean
  theme: Theme
}

export function ThemeTitle({ isActive, theme }: ThemeTitleProps) {
  return (
    <span
      className={clsx(
        'mt-2 flex items-center gap-1 px-1',
        !isActive && 'text-muted-foreground',
      )}
    >
      <Check
        size={16}
        strokeWidth={2}
        className={clsx(!isActive && 'hidden')}
        aria-hidden="true"
      />
      <Minus
        size={16}
        strokeWidth={2}
        className={clsx(isActive && 'hidden')}
        aria-hidden="true"
      />
      <span className="text-xs font-medium">{themeName(theme)}</span>
    </span>
  )
}
