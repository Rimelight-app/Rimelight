import { CSSProperties } from 'react'
import { usePaletteStore } from '@/store/palette.store'

/**
 * Liquid Glass window background (0.7.0, Hristo's option D): dark, with a
 * light tint of the playing song's cover colour over the whole window and a
 * soft glow of that colour at the top. Sharp and plain on purpose: the glass
 * pieces need sharp content behind them to bend, so no blurred cover here.
 * The colour changes smoothly with the song (a registered colour property,
 * liquid.css).
 */
export function LiquidBackdrop() {
  const [r, g, b] = usePaletteStore((s) => s.palette[0])
  const style = {
    '--lg-cover': `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`,
  } as CSSProperties

  return (
    <div aria-hidden className="lg-backdrop" style={style}>
      <div className="lg-backdrop-tint" />
      <div className="lg-backdrop-glow" />
    </div>
  )
}
