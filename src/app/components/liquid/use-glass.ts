import { RefObject, useLayoutEffect, useState } from 'react'
import { useFullscreenStage } from '@/app/components/fullscreen/stage'
import { useEffectsStore } from '@/store/effects.store'
import { useThemeStore } from '@/store/theme.store'
import { Theme } from '@/types/themeContext'
import { createLens, GlassThickness, GlassVariant } from './lens'

/**
 * Liquid Glass runs in one of three modes:
 *  - off: another theme is on (nothing here touches the page),
 *  - full: real bending, rainbow rim and light,
 *  - frosted: plain frosted glass (blur only), with Reduce effects on.
 * 0.7.1: it bends on every computer; 0.7.0 asked whether the window was drawn
 * with GPU acceleration, and that check was wrong on Windows (Hristo removed
 * it, with its note and the RIMELIGHT_GPU override). Without acceleration
 * the bending still works, only slower.
 */
export type LiquidMode = 'off' | 'full' | 'frosted'

export function liquidMode(theme: Theme, reduceEffects: boolean): LiquidMode {
  if (theme !== Theme.LiquidGlass) return 'off'
  return reduceEffects ? 'frosted' : 'full'
}

export function useLiquidMode(): LiquidMode {
  const theme = useThemeStore((s) => s.theme)
  const reduce = useEffectsStore((s) => s.reduceEffects)
  return liquidMode(theme, reduce)
}

export const useIsLiquid = () =>
  useThemeStore((s) => s.theme === Theme.LiquidGlass)

export interface GlassOptions {
  thickness?: GlassThickness
  variant?: GlassVariant
  /** Turn the lens off (e.g. while the piece is hidden). */
  disabled?: boolean
}

function radiusOf(node: HTMLElement, w: number, h: number) {
  const r = Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0
  return Math.min(r, w / 2, h / 2)
}

/**
 * Gives a node its own lens: its backdrop is bent through an SVG filter that
 * matches its size and corner radius, rebuilt only when the size changes.
 * Returns the cleanup.
 */
function attachLens(
  node: HTMLElement,
  thickness: GlassThickness,
  variant: GlassVariant,
) {
  const lens = createLens(thickness, variant)
  // The still picture under a settled piece (liquid.css). Set there and not on
  // the piece: everything in the panel would inherit it and be styled again.
  const sample = node.querySelector<HTMLElement>(':scope > .lg-sample')
  const apply = () => {
    const w = node.offsetWidth
    const h = node.offsetHeight
    if (!w || !h) return
    lens.update(w, h, radiusOf(node, w, h))
    if (!node.style.backdropFilter) {
      const url = `url(#${lens.id})`
      node.style.backdropFilter = url
      sample?.style.setProperty('--lg-gutter-filter', url)
    }
  }
  apply()
  // The bending is there from the first frame: the piece itself fades or
  // slides in. (Until follow-up 2 the bending faded in over 200 ms, but every
  // step changed the filter, and Chromium rebuilt it, map and all, on every
  // frame of that — the queue panel, menus and Settings opened in jerks.)
  let raf = 0
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(apply)
  })
  ro.observe(node)
  node.dataset.lens = lens.id
  return () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    node.style.backdropFilter = ''
    sample?.style.removeProperty('--lg-gutter-filter')
    delete node.dataset.lens
    lens.remove()
  }
}

/**
 * Gives an element its own lens while Liquid Glass is on (full mode). The look
 * around it (fill, rim light, shadow) comes from the .lg-glass classes
 * (liquid.css). In the other modes it leaves the element alone.
 */
export function useGlass(
  ref: RefObject<HTMLElement | null>,
  {
    thickness = 'bar',
    variant = 'regular',
    disabled = false,
  }: GlassOptions = {},
) {
  const mode = useLiquidMode()
  const paused = useFullscreenStage((s) => s.lensPaused)
  const on = mode === 'full' && !disabled && !paused

  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !on) return
    return attachLens(node, thickness, variant)
  }, [ref, on, thickness, variant])

  return mode
}

/**
 * The same for elements that appear later (menus and pop-overs in portals):
 * returns a ref callback and the classes to add ('' in the other themes, and
 * the callback then does nothing).
 */
export function useGlassNode({
  thickness = 'thick',
  variant = 'regular',
}: GlassOptions = {}): [(node: HTMLElement | null) => void, string] {
  const mode = useLiquidMode()
  const [node, setNode] = useState<HTMLElement | null>(null)
  const on = mode === 'full'

  useLayoutEffect(() => {
    if (!node || !on) return
    return attachLens(node, thickness, variant)
  }, [node, on, thickness, variant])

  return [setNode, glassClass(mode, thickness, variant)]
}

/** One ref callback for several refs (a forwarded ref and our own). */
export function mergeRefs<T>(
  ...refs: (
    | ((node: T | null) => void)
    | { current: T | null }
    | null
    | undefined
  )[]
) {
  return (node: T | null) => {
    for (const r of refs) {
      if (typeof r === 'function') r(node)
      else if (r) r.current = node
    }
  }
}

/** The classes for a glass piece in Liquid Glass ('' in the other themes). */
export function glassClass(
  mode: LiquidMode,
  thickness: GlassThickness = 'bar',
  variant: GlassVariant = 'regular',
) {
  if (mode === 'off') return ''
  return `lg-glass lg-${thickness} lg-${variant}`
}
