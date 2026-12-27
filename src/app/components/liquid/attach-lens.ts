import { createLens, type GlassThickness, type GlassVariant } from './lens'

function radiusOf(node: HTMLElement, w: number, h: number) {
  const r = Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0
  return Math.min(r, w / 2, h / 2)
}

/**
 * Gives a node its own lens: its backdrop is bent through an SVG filter that
 * matches its size and corner radius, rebuilt only when the size changes.
 * Returns the cleanup.
 */
export function attachLens(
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
