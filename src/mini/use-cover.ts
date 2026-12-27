import { useEffect, useState } from 'react'
import { times } from '@/design/tokens'
import { FALLBACK_PALETTE } from '@/store/palette.store'
import { blurredCoverUrl, extractPalette, rgb } from '@/utils/coverImage'
import { usePage } from './state'

/** One cover as it is shown: the picture, its blurred copy, its colour. */
export type Layer = {
  id: number
  cover: string | null
  /** null: no picture. */
  url: string | null
  blurred: string | null
  colour: string
}

/** How long the old cover stays while the new one is on its way. */
const WAIT_MS = 400

/** As the app's background (app-backdrop.tsx, MOST_LIGHT). */
const MOST_LIGHT = { glass: 154, liquid: 222 }

let ids = 0

/**
 * The playing song's cover, and the one before it while the new one fades in
 * over it. A picture is unpacked before it is shown, and the background comes
 * from the same one, so the two change together. The small picture from the
 * list of next songs is there at once; the large one takes its place.
 */
export function useCover() {
  const cover = usePage((s) => s.state?.song?.cover ?? null)
  const known = usePage((s) => (cover ? s.pictures[cover] : undefined))
  const look = usePage((s) => s.state?.look)
  const ready = usePage((s) => s.state !== null)
  const liquid = look?.theme === 'liquid-glass'
  const most =
    look?.backdrop === 'normal'
      ? MOST_LIGHT[liquid ? 'liquid' : 'glass']
      : undefined
  const [layers, setLayers] = useState<Layer[]>([])

  const url = known?.large ?? known?.row
  // It is known that there is none.
  const none = !cover || (known && !url)

  useEffect(() => {
    if (!ready) return
    let off = false
    const show = (layer: Omit<Layer, 'id'>) => {
      if (off) return
      setLayers((all) => {
        const last = all.at(-1)
        // A better picture, or another background, of the same cover.
        if (last && last.cover === layer.cover && last.url && layer.url)
          return [...all.slice(0, -1), { ...layer, id: last.id }]
        if (last && !last.url && !layer.url) return all
        return [...all.slice(-1), { ...layer, id: ++ids }]
      })
    }
    const nothing = () =>
      show({
        cover,
        url: null,
        blurred: null,
        colour: rgb(FALLBACK_PALETTE[0]),
      })
    if (none) {
      nothing()
      return
    }
    if (!url) {
      const timer = window.setTimeout(nothing, WAIT_MS)
      return () => {
        off = true
        window.clearTimeout(timer)
      }
    }
    const img = new Image()
    img.src = url
    img.decode().then(() => {
      if (off) return
      let blurred: string | null = null
      let colour = rgb(FALLBACK_PALETTE[0])
      try {
        blurred = blurredCoverUrl(img, { most })
        colour = rgb(extractPalette(img)[0])
      } catch {
        // The plain background.
      }
      show({ cover, url, blurred, colour })
    }, nothing)
    return () => {
      off = true
    }
  }, [cover, url, none, most, ready])

  // The one below isn't seen any more once the new one has faded in.
  useEffect(() => {
    if (layers.length < 2) return
    const timer = window.setTimeout(
      () => setLayers((all) => all.slice(-1)),
      times.backdrop + 100,
    )
    return () => window.clearTimeout(timer)
  }, [layers])

  return layers
}
