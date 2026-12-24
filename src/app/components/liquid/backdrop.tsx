import { useLayoutEffect } from 'react'
import { usePaletteStore } from '@/store/palette.store'
import { liveStyle } from '@/utils/live-style'

/** Gives what changes with the song to everything that uses it in liquid.css. */
export const setCoverStyle = liveStyle(
  ':is(.lg-backdrop-tint, .lg-backdrop-glow, .lg-table-band, .lg-table-bg, .lg-sample-view, .lg-login-fields)',
)

/**
 * The playing cover's main colour as --lg-cover: Liquid Glass's
 * window tint and glow use it (liquid.css). It changes smoothly with the song
 * (a registered colour property). Set in every theme (Glass doesn't use it),
 * so switching to Liquid Glass starts with the right colour instead of
 * sliding over from a default one (follow-up 4).
 */
export function useLiquidCoverColor() {
  const [r, g, b] = usePaletteStore((s) => s.palette[0])

  useLayoutEffect(() => {
    setCoverStyle(
      '--lg-cover',
      `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`,
    )
  }, [r, g, b])
}

/**
 * Liquid Glass window background, Cover background "Dim" (0.7.0, Hristo's
 * option D): dark, with a light tint of the playing song's cover colour over
 * the whole window and a soft glow of that colour at the top. "Off": plain
 * dark. ("Normal" and "Vivid" show the blurred cover: app-backdrop.tsx.)
 */
export function LiquidBackdrop({ plain = false }: { plain?: boolean }) {
  return (
    <div aria-hidden className="lg-backdrop">
      {!plain && <div className="lg-backdrop-tint" />}
      {!plain && <div className="lg-backdrop-glow" />}
    </div>
  )
}
