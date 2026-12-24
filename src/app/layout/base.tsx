import { CSSProperties, memo, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FullscreenMode } from '@/app/components/fullscreen/page'
import { useFullscreenStage } from '@/app/components/fullscreen/stage'
import { AppBackdrop } from '@/app/components/glass/app-backdrop'
import { NavRail } from '@/app/components/glass/nav-rail'
import { usePanelMotion } from '@/app/components/glass/panel-motion'
import { SidePanel } from '@/app/components/glass/side-panel'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { Player } from '@/app/components/player/player'
import { QueuePill } from '@/app/components/player/queue-pill'
import { CreatePlaylistDialog } from '@/app/components/playlist/form-dialog'
import { RemovePlaylistDialog } from '@/app/components/playlist/remove-dialog'
import { SongInfoDialog } from '@/app/components/song/info-dialog'
import { Header } from '@/app/layout/header'
import { LiquidHeader } from '@/app/layout/liquid-header'
import { cn } from '@/lib/utils'
import {
  useLyricsState,
  useMainDrawerState,
  usePlayerFullscreen,
  useQueueState,
} from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { MainRoutes } from './main'
import { PageInset, Shell } from './shell'

const MemoHeader = memo(Header)
const MemoLiquidHeader = memo(LiquidHeader)
const MemoPlayer = memo(Player)
const MemoSongInfoDialog = memo(SongInfoDialog)
const MemoRemovePlaylistDialog = memo(RemovePlaylistDialog)
const MemoFullscreenMode = memo(FullscreenMode)
// Opening or closing the right-hand panel re-renders this layout; these
// don't depend on it, so they skip that render (0.6.8: a quicker start).
const MemoMainRoutes = memo(MainRoutes)
const MemoNavRail = memo(NavRail)
const MemoQueuePill = memo(QueuePill)
const MemoAppBackdrop = memo(AppBackdrop)

/**
 * The page behind isn't laid out while it rests. If the window changes its
 * size meanwhile (many go to full screen with the player), that is made up for
 * in a quiet moment, not in the first frame in which the sheet slides away.
 */
function useReadyBehind(resting: boolean) {
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!resting) return
    let timer = 0
    let idle = 0
    // Asking where it is lays it out, also while it rests.
    const layOut = () =>
      page.current?.firstElementChild?.getBoundingClientRect()
    const resized = () => {
      window.clearTimeout(timer)
      window.cancelIdleCallback(idle)
      timer = window.setTimeout(() => {
        idle = window.requestIdleCallback(layOut, { timeout: 1000 })
      }, 200)
    }
    window.addEventListener('resize', resized)
    return () => {
      window.removeEventListener('resize', resized)
      window.clearTimeout(timer)
      window.cancelIdleCallback(idle)
    }
  }, [resting])
  return page
}

let startPageApplied = false

/** Opens the page chosen in Settings → Appearance once per launch. */
function useStartPage() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const startPage = useRimelightSettings((s) => s.startPage)

  // biome-ignore lint/correctness/useExhaustiveDependencies: only on first mount
  useEffect(() => {
    if (startPageApplied) return
    startPageApplied = true
    if (pathname === '/' && startPage !== '/')
      navigate(startPage, { replace: true })
  }, [])
}

export default function BaseLayout() {
  useStartPage()
  const { mainDrawerState } = useMainDrawerState()
  const { lyricsState } = useLyricsState()
  const { queueState } = useQueueState()
  // The page narrows together with the panel's slide (panel-motion.ts).
  const panelShown = usePanelMotion((s) => s.shown)
  const panelOpen = mainDrawerState && (lyricsState || queueState) && panelShown
  const { isFullscreen } = usePlayerFullscreen()
  const liquid = useIsLiquid()
  // The page behind the fullscreen player rests while the sheet covers all of
  // it (fullscreen/stage.ts).
  const behindHidden = useFullscreenStage((s) => s.behindHidden)
  const hideBehind = isFullscreen && behindHidden
  const shell = useReadyBehind(hideBehind)

  // Liquid Glass (0.7.0): content runs edge to edge under the floating glass
  // pieces; the page keeps its distance from them with padding inside the
  // scroll area (liquid.css .lg-page), so at rest nothing sits under the
  // glass. One tree for every theme: switching themes must not remount the
  // player (it holds the audio). The other themes keep their layout exactly.
  return (
    <div className="h-screen w-screen overflow-hidden">
      <div className={cn(hideBehind && 'cp-behind-fullscreen')}>
        <MemoAppBackdrop />
      </div>
      <Shell
        ref={shell}
        className={cn(
          'bg-transparent',
          liquid && 'lg-shell',
          hideBehind && 'cp-behind-fullscreen',
        )}
      >
        {liquid ? <MemoLiquidHeader /> : <MemoHeader />}
        <MemoNavRail />
        <PageInset
          className={
            liquid
              ? 'lg-main w-full bg-transparent'
              : cn(
                  'w-full bg-transparent pl-[--content-inset-left] pr-3 transition-[padding]',
                  panelOpen && 'pr-[calc(var(--side-panel-width)+24px)]',
                )
          }
          style={
            liquid
              ? ({
                  '--cp-panel-time': panelOpen ? '260ms' : '200ms',
                  '--lg-content-right': panelOpen
                    ? 'calc(var(--side-panel-width) + 24px)'
                    : '12px',
                } as CSSProperties)
              : {
                  transitionDuration: panelOpen ? '260ms' : '200ms',
                  transitionTimingFunction: 'var(--cp-settle)',
                }
          }
        >
          <MemoMainRoutes />
        </PageInset>
        {liquid && <div aria-hidden className="lg-edge lg-edge-top" />}
        {liquid && <div aria-hidden className="lg-edge lg-edge-bottom" />}
        <SidePanel />
        <MemoPlayer />
        <MemoQueuePill />
      </Shell>
      <MemoSongInfoDialog />
      <MemoRemovePlaylistDialog />
      <CreatePlaylistDialog />
      <MemoFullscreenMode />
    </div>
  )
}
