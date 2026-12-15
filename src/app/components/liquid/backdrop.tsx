import { useLayoutEffect } from 'react'
import { usePaletteStore } from '@/store/palette.store'

/**
 * The playing cover's main colour as --lg-cover on the root (Liquid Glass,
 * 0.7.0): the window background's tint and glow and the pinned table header
 * use it. It changes smoothly with the song (a registered colour property,
 * liquid.css).
 */
export function useLiquidCoverColor(on: boolean) {
  const [r, g, b] = usePaletteStore((s) => s.palette[0])

  useLayoutEffect(() => {
    if (!on) return
    const root = document.documentElement
    root.style.setProperty(
      '--lg-cover',
      `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`,
    )
  }, [on, r, g, b])

  useLayoutEffect(() => {
    if (!on) return
    return () => {
      document.documentElement.style.removeProperty('--lg-cover')
    }
  }, [on])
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
