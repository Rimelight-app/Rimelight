import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import {
  LiquidBackdrop,
  useLiquidCoverColor,
} from '@/app/components/liquid/backdrop'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'
import { usePaletteStore } from '@/store/palette.store'
import { usePlayerCurrentSong } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { blurredCoverUrl, extractPalette, loadCover } from '@/utils/coverImage'

type Layer = { url: string; id: number }

/** Covers that have already faded in. */
const faded = new WeakSet<Layer>()

/**
 * Window-wide backdrop: the current cover, pre-blurred on a tiny canvas and
 * stretched, with a dark wash. Also publishes the cover palette.
 */
export function AppBackdrop() {
  const song = usePlayerCurrentSong()
  const coverArt = song?.coverArt
  const setPalette = usePaletteStore((s) => s.setPalette)
  const [cover, setCover] = useState<HTMLImageElement>()
  const [layers, setLayers] = useState<Layer[]>([])
  const mode = useRimelightSettings((s) => s.backdrop)
  const liquid = useIsLiquid()
  const showArt = mode !== 'off' && !(liquid && mode === 'dim')
  useLiquidCoverColor()

  useEffect(() => {
    if (!coverArt) return
    let cancelled = false
    loadCover(getSimpleCoverArtUrl(coverArt, 'song', '150'))
      .then((img) => {
        if (cancelled) return
        try {
          setPalette(extractPalette(img))
        } catch {
          /* keep previous palette */
        }
        setCover(img)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [coverArt, setPalette])

  // Dim and Off still need the palette. Keep just the latest decoded image
  // so revealing artwork needs neither a refetch nor a stale first frame.
  const rendered = useRef(new WeakSet<HTMLImageElement>())
  useLayoutEffect(() => {
    if (!showArt || !cover || rendered.current.has(cover)) return
    try {
      const url = blurredCoverUrl(cover)
      rendered.current.add(cover)
      setLayers((prev) => [...prev.slice(-1), { url, id: Date.now() }])
    } catch {
      // If the canvas cannot be read, retain the previous background.
    }
  }, [cover, showArt])

  // Remember which covers have faded in (after they are drawn).
  useEffect(() => {
    if (!showArt) return
    const timer = window.setTimeout(() => {
      for (const layer of layers) faded.add(layer)
    }, 1300)
    return () => window.clearTimeout(timer)
  }, [layers, showArt])

  // Liquid Glass: the window background as CSS on the root too, so pinned
  // things (the column titles on Songs and Favorites) can paint exactly the
  // same background behind them (liquid.css, --lg-window-bg; follow-up 4).
  const latest = showArt ? layers[layers.length - 1]?.url : undefined
  useLayoutEffect(() => {
    if (!liquid) return
    const root = document.documentElement
    // While the cover is cross-fading the gutters need the real backdrop.
    // Once settled, their background is independent of page scrolling.
    if (mode !== 'off' && cover) root.dataset.lgFading = ''
    const settle = window.setTimeout(() => {
      delete root.dataset.lgFading
    }, 1300)
    root.dataset.lgBg = mode
    if (latest) root.style.setProperty('--lg-bg-cover', `url(${latest})`)
    return () => {
      window.clearTimeout(settle)
      delete root.dataset.lgFading
      delete root.dataset.lgBg
      root.style.removeProperty('--lg-bg-cover')
    }
  }, [liquid, mode, latest, cover])

  const switching =
    document.documentElement.classList.contains('cp-theme-switching')

  // Liquid Glass (0.7.0), Cover background: Dim = its own sharp background
  // (option D), Off = plain dark; Vivid = the blurred cover as Glass shows it
  // on Normal, Normal = that blurred cover, darker (halfway to Dim). The
  // content on top stays sharp in every mode.
  if (liquid && (mode === 'dim' || mode === 'off'))
    return <LiquidBackdrop plain={mode === 'off'} />

  const wash = liquid
    ? mode === 'vivid'
      ? 'absolute inset-0 bg-gradient-to-b from-black/35 via-black/45 to-black/65'
      : 'absolute inset-0 bg-gradient-to-b from-black/55 via-black/65 to-black/80'
    : mode === 'vivid'
      ? 'absolute inset-0 bg-gradient-to-b from-black/15 via-black/25 to-black/50'
      : mode === 'dim'
        ? 'absolute inset-0 bg-gradient-to-b from-black/55 via-black/65 to-black/80'
        : 'absolute inset-0 bg-gradient-to-b from-black/35 via-black/45 to-black/65'

  return (
    <div
      aria-hidden
      className="fixed inset-0 -z-10 overflow-hidden bg-[hsl(240_14%_5%)] pointer-events-none"
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_0%,rgb(70_70_90/0.35),transparent_60%),radial-gradient(90%_70%_at_100%_100%,rgb(40_40_60/0.4),transparent_60%)]" />

      {mode !== 'off' &&
        layers.map((layer) => (
          <div
            key={layer.id}
            className={cn(
              'absolute -inset-[6%] bg-cover bg-center',
              // A new song's cover fades in. During a theme switch (the
              // window cross-fades, follow-up 4) a cover that was already
              // shown comes back at once instead of fading in a second time.
              !(switching && faded.has(layer)) && 'animate-backdrop-in',
            )}
            style={{ backgroundImage: `url(${layer.url})` }}
          />
        ))}

      <div className={wash} />
    </div>
  )
}
