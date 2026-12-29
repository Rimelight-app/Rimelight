import { memo, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FullscreenMode } from '@/app/components/fullscreen/page'
import { useFullscreenStage } from '@/app/components/fullscreen/stage'
import { AppBackdrop } from '@/app/components/glass/app-backdrop'
import { NavRail } from '@/app/components/glass/nav-rail'
import { usePageGlide } from '@/app/components/glass/page-glide'
import { SidePanel } from '@/app/components/glass/side-panel'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { Player } from '@/app/components/player/player'
import { QueuePill } from '@/app/components/player/queue-pill'
import { AlreadyThereDialog } from '@/app/components/playlist/already-there-dialog'
import { RemovePlaylistDialog } from '@/app/components/playlist/remove-dialog'
import { SongInfoDialog } from '@/app/components/song/info-dialog'
import { Header } from '@/app/layout/header'
import { LiquidHeader } from '@/app/layout/liquid-header'
import { cn } from '@/lib/utils'
import { page } from '@/routes/page'
import { usePlayerFullscreen } from '@/store/player.store'
import { usePlaylists } from '@/store/playlists.store'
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

const PlaylistForm = page(() => import('@/app/components/playlist/form-dialog'))

/** Create and edit a playlist. Its forms library is large and isn't loaded
 * before the window is asked for the first time (0.8.1). */
function PlaylistDialog() {
  const { playlistDialogState: open } = usePlaylists()
  const asked = useRef(false)
  asked.current ||= open
  return asked.current ? <PlaylistForm /> : null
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
  // The page makes room for the right-hand panel: `data-panel` on its inset.
  usePageGlide()
  const { isFullscreen } = usePlayerFullscreen()
  const liquid = useIsLiquid()
  // The page behind the fullscreen player rests while the sheet covers all of
  // it (fullscreen/stage.ts).
  const behindHidden = useFullscreenStage((s) => s.behindHidden)
  const hideBehind = isFullscreen && behindHidden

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
        // Not for screen readers either; the keyboard: fullscreen/page.tsx.
        aria-hidden={hideBehind || undefined}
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
              : 'w-full bg-transparent pl-[--content-inset-left] pr-3'
          }
        >
          <MemoMainRoutes />
        </PageInset>
        {liquid && <div aria-hidden className="lg-edge lg-edge-top" />}
        {liquid && <div aria-hidden className="lg-edge lg-edge-bottom" />}
        <SidePanel />
        <MemoPlayer />
      </Shell>
      <MemoQueuePill />
      <MemoSongInfoDialog />
      <MemoRemovePlaylistDialog />
      <AlreadyThereDialog />
      <PlaylistDialog />
      <MemoFullscreenMode />
    </div>
  )
}
