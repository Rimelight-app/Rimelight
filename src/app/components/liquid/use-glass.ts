import { RefObject, useLayoutEffect, useState } from 'react'
import { create } from 'zustand'
import { useFullscreenStage } from '@/app/components/fullscreen/stage'
import { useEffectsStore } from '@/store/effects.store'
import { useThemeStore } from '@/store/theme.store'
import { Theme } from '@/types/themeContext'
import { isDesktop } from '@/utils/desktop'
import { createLens, GlassThickness, GlassVariant } from './lens'

/**
 * Liquid Glass (0.7.0) runs in one of three modes:
 *  - off: another theme is on (nothing here touches the page),
 *  - full: real bending, rainbow rim and light (needs GPU acceleration),
 *  - frosted: plain frosted glass (blur only) — with Reduce effects on, or
 *    when the computer draws without GPU acceleration.
 */
export type LiquidMode = 'off' | 'full' | 'frosted'

/** null until the main process answered. */
export const useGpuStore = create<{ gpu: boolean | null }>()(() => ({
  gpu: null,
}))

let asked = false
function askGpu() {
  if (asked) return
  asked = true
  if (!isDesktop() || !window.api?.gpuAcceleration) {
    // The web build: Chromium draws with the GPU when it can.
    useGpuStore.setState({ gpu: true })
    return
  }
  window.api
    .gpuAcceleration()
    .then((gpu) => useGpuStore.setState({ gpu }))
    .catch(() => useGpuStore.setState({ gpu: false }))
}

export function liquidMode(
  theme: Theme,
  reduceEffects: boolean,
  gpu: boolean | null,
): LiquidMode {
  if (theme !== Theme.LiquidGlass) return 'off'
  if (reduceEffects || gpu === false) return 'frosted'
  return gpu ? 'full' : 'frosted'
}

export function useLiquidMode(): LiquidMode {
  const theme = useThemeStore((s) => s.theme)
  const reduce = useEffectsStore((s) => s.reduceEffects)
  const gpu = useGpuStore((s) => s.gpu)
  if (theme === Theme.LiquidGlass) askGpu()
  return liquidMode(theme, reduce, gpu)
}

export const useIsLiquid = () =>
  useThemeStore((s) => s.theme === Theme.LiquidGlass)

export interface GlassOptions {
  thickness?: GlassThickness
  variant?: GlassVariant
  /** Turn the lens off (e.g. while the piece is hidden). */
  disabled?: boolean
}

/** How long the bending takes to fade in. */
const BEND_IN_MS = 200

function radiusOf(node: HTMLElement, w: number, h: number) {
  const r = Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0
  return Math.min(r, w / 2, h / 2)
}

/**
 * Gives a node its own lens: its backdrop is bent through an SVG filter that
 * matches its size and corner radius, rebuilt only when the size changes, and
 * the bending fades in. Returns the cleanup.
 */
function attachLens(
  node: HTMLElement,
  thickness: GlassThickness,
  variant: GlassVariant,
) {
  const lens = createLens(thickness, variant)
  const apply = () => {
    const w = node.offsetWidth
    const h = node.offsetHeight
    if (!w || !h) return
    lens.update(w, h, radiusOf(node, w, h))
    node.style.backdropFilter = `url(#${lens.id})`
  }
  apply()
  // The bending fades in (new pieces, menus, and after the fullscreen player).
  let fade = 0
  const t0 = performance.now()
  lens.setAmount(0)
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / BEND_IN_MS)
    lens.setAmount(1 - (1 - k) ** 3)
    if (k < 1) fade = requestAnimationFrame(step)
  }
  fade = requestAnimationFrame(step)
  let raf = 0
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(apply)
  })
  ro.observe(node)
  node.dataset.lens = lens.id
  return () => {
    cancelAnimationFrame(raf)
    cancelAnimationFrame(fade)
    ro.disconnect()
    node.style.backdropFilter = ''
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
