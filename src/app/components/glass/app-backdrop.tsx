import { useEffect, useLayoutEffect, useState } from 'react'
import {
  LiquidBackdrop,
  setCoverStyle,
  useLiquidCoverColor,
} from '@/app/components/liquid/backdrop'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import {
  BACKDROP_FADE_MS,
  useCoverPicture,
} from '@/app/hooks/use-cover-picture'
import { cn } from '@/lib/utils'
import { FALLBACK_PALETTE, usePaletteStore } from '@/store/palette.store'
import { usePlayerCurrentSong } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { blurredCoverUrl, extractPalette } from '@/utils/coverImage'

/** `url` null: no picture, the plain background comes back. */
type Layer = { url: string | null; id: number }

/** The background without a picture. */
const PLAIN =
  'radial-gradient(120% 80% at 20% 0%, rgb(70 70 90 / 0.35), transparent 60%), radial-gradient(90% 70% at 100% 100%, rgb(40 40 60 / 0.4), transparent 60%), hsl(240 14% 5%)'

/**
 * How bright a cover may be behind the text in the Normal background (0.7.5,
 * coverImage.ts, glareOf): what is left of it under the wash's lightest part
 * is about 100 of 255 in both themes. Vivid is left as bright as it is; Dim
 * is dark enough by itself.
 */
const MOST_LIGHT = { glass: 154, liquid: 222 }

let layerId = 0

/** Covers that have already faded in. */
const faded = new WeakSet<Layer>()

/**
 * Window-wide backdrop: the current cover, pre-blurred on a tiny canvas and
 * stretched, with a dark wash. Also publishes the cover palette.
 */
export function AppBackdrop() {
  const song = usePlayerCurrentSong()
  const setPalette = usePaletteStore((s) => s.setPalette)
  const [layers, setLayers] = useState<Layer[]>([])
  const mode = useRimelightSettings((s) => s.backdrop)
  const liquid = useIsLiquid()
  const showArt = mode !== 'off' && !(liquid && mode === 'dim')
  useLiquidCoverColor()

  // A late, failed or missing cover: hooks/use-cover-picture.ts (0.7.5).
  const cover = useCoverPicture(song?.coverArt)
  useEffect(() => {
    try {
      setPalette(cover ? extractPalette(cover) : FALLBACK_PALETTE)
    } catch {
      /* keep previous palette */
    }
  }, [cover, setPalette])

  // Dim and Off still need the palette. Keep just the latest decoded image
  // so revealing artwork needs neither a refetch nor a stale first frame.
  useLayoutEffect(() => {
    if (!showArt) return
    let url: string | null = null
    try {
      url = cover
        ? blurredCoverUrl(cover, {
            most:
              mode === 'normal'
                ? MOST_LIGHT[liquid ? 'liquid' : 'glass']
                : undefined,
          })
        : null
    } catch {
      // If the canvas cannot be read, retain the previous background.
      return
    }
    // The same picture again (songs of one album): nothing to fade.
    setLayers((prev) =>
      (prev.at(-1)?.url ?? null) === url
        ? prev
        : [...prev.slice(-1), { url, id: ++layerId }],
    )
  }, [cover, liquid, mode, showArt])

  // Remember which covers have faded in (after they are drawn).
  useEffect(() => {
    if (!showArt) return
    const timer = window.setTimeout(() => {
      for (const layer of layers) faded.add(layer)
    }, BACKDROP_FADE_MS + 100)
    return () => window.clearTimeout(timer)
  }, [layers, showArt])

  // Liquid Glass: the window background as CSS too, so pinned things (the
  // column titles on Songs and Favorites) can paint exactly the same
  // background behind them (liquid.css, --lg-window-bg; follow-up 4).
  useLayoutEffect(() => {
    if (!liquid) return
    const root = document.documentElement
    root.dataset.lgBg = mode
    return () => {
      delete root.dataset.lgBg
    }
  }, [liquid, mode])
  const latest = showArt ? layers[layers.length - 1]?.url : undefined
  useLayoutEffect(() => {
    if (!liquid) return
    setCoverStyle('--lg-bg-cover', latest ? `url(${latest})` : null)
    return () => setCoverStyle('--lg-bg-cover', null)
  }, [liquid, latest])
  // While the cover is cross-fading the gutters need the real backdrop. Once
  // settled, their background is independent of page scrolling.
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for every picture
  useLayoutEffect(() => {
    if (!liquid || mode === 'off' || !cover) return
    const root = document.documentElement
    root.dataset.lgFading = ''
    const settle = window.setTimeout(() => {
      delete root.dataset.lgFading
    }, BACKDROP_FADE_MS + 100)
    return () => {
      window.clearTimeout(settle)
      delete root.dataset.lgFading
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
      <div className="absolute inset-0" style={{ background: PLAIN }} />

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
            style={
              layer.url
                ? { backgroundImage: `url(${layer.url})` }
                : { background: PLAIN }
            }
          />
        ))}

      <div className={wash} />
    </div>
  )
}
