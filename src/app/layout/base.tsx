import { memo, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FullscreenMode } from '@/app/components/fullscreen/page'
import { AppBackdrop } from '@/app/components/glass/app-backdrop'
import { NavRail } from '@/app/components/glass/nav-rail'
import { SidePanel } from '@/app/components/glass/side-panel'
import { Player } from '@/app/components/player/player'
import { QueuePill } from '@/app/components/player/queue-pill'
import { CreatePlaylistDialog } from '@/app/components/playlist/form-dialog'
import { RemovePlaylistDialog } from '@/app/components/playlist/remove-dialog'
import { SongInfoDialog } from '@/app/components/song/info-dialog'
import {
  MainSidebarInset,
  MainSidebarProvider,
} from '@/app/components/ui/main-sidebar'
import { Header } from '@/app/layout/header'
import { cn } from '@/lib/utils'
import {
  useLyricsState,
  useMainDrawerState,
  usePlayerFullscreen,
  useQueueState,
} from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { MainRoutes } from './main'

const MemoHeader = memo(Header)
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
  const panelOpen = mainDrawerState && (lyricsState || queueState)
  const { isFullscreen } = usePlayerFullscreen()

  return (
    <div className="h-screen w-screen overflow-hidden">
      <div className={cn(isFullscreen && 'cp-behind-fullscreen')}>
        <MemoAppBackdrop />
      </div>
      <MainSidebarProvider
        className={cn('bg-transparent', isFullscreen && 'cp-behind-fullscreen')}
      >
        <MemoHeader />
        <MemoNavRail />
        <MainSidebarInset
          className={cn(
            'w-full bg-transparent pl-[--content-inset-left] pr-3 transition-[padding] duration-300',
            panelOpen && 'pr-[calc(var(--side-panel-width)+24px)]',
          )}
        >
          <MemoMainRoutes />
        </MainSidebarInset>
        <SidePanel />
        <MemoPlayer />
        <MemoQueuePill />
      </MainSidebarProvider>
      <MemoSongInfoDialog />
      <MemoRemovePlaylistDialog />
      <CreatePlaylistDialog />
      <MemoFullscreenMode />
    </div>
  )
}
