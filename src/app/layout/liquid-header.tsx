import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { LibraryTabs } from '@/app/components/glass/library-tabs'
import { RimelightLogo } from '@/app/components/glass/logo'
import { UserDropdown } from '@/app/components/header/user-dropdown'
import { GlassPiece } from '@/app/components/liquid/glass-piece'
import { useAppWindow } from '@/app/hooks/use-app-window'
import useNavigationHistory from '@/app/hooks/use-navigation-history'
import i18n from '@/i18n'
import { isLinux, isMacOS, isWindows } from '@/utils/desktop'

/** Back and forward as one small glass capsule (Liquid Glass, 0.7.0). */
function NavCapsule() {
  const { canGoBack, canGoForward, goBack, goForward } = useNavigationHistory()
  const button = (enabled: boolean) =>
    clsx(
      'lg-press flex size-8 items-center justify-center rounded-full outline-none transition-colors',
      'focus-visible:ring-2 focus-visible:ring-white/70',
      enabled
        ? 'text-white/85 hover:bg-[--lg-fill-hover] hover:text-white'
        : 'cursor-not-allowed text-white/30',
    )
  return (
    <GlassPiece
      thickness="thin"
      className="electron-no-drag flex h-9 items-center gap-0.5 rounded-full px-0.5"
    >
      <button
        type="button"
        aria-label={i18n.t('rimelight.names.back')}
        className={button(canGoBack)}
        disabled={!canGoBack}
        onClick={goBack}
      >
        <ChevronLeft className="size-[18px]" strokeWidth={2} />
      </button>
      <button
        type="button"
        aria-label={i18n.t('rimelight.names.forward')}
        className={button(canGoForward)}
        disabled={!canGoForward}
        onClick={goForward}
      >
        <ChevronRight className="size-[18px]" strokeWidth={2} />
      </button>
    </GlassPiece>
  )
}

/**
 * Liquid Glass top (0.7.0): no bar, just floating pieces over the content —
 * the logo, back/forward as one capsule, the library tabs as a capsule in the
 * centre and the account button on the right. The window buttons keep their
 * place. Content scrolls under all of it.
 */
export function LiquidHeader() {
  const { isFullscreen } = useAppWindow()

  return (
    <header className="lg-header fixed inset-x-0 top-0 z-20 grid h-header grid-cols-[1fr_auto_1fr] items-center pr-3 electron-drag">
      <div className="flex items-center">
        {isMacOS && !isFullscreen && <div className="w-[70px]" />}
        <div className="mr-3 flex w-[calc(var(--rail-width)+12px)] justify-center pl-3">
          <RimelightLogo className="size-[26px] drop-shadow-[0_2px_8px_rgb(0_0_0/0.45)]" />
        </div>
        <NavCapsule />
      </div>
      {/* The centre column stays (empty off the library pages), so the
          account button keeps its place on the right. */}
      <div className="flex justify-center">
        <LibraryTabs />
      </div>
      <div className="flex items-center justify-end gap-2">
        <GlassPiece
          thickness="thin"
          className="lg-account electron-no-drag flex size-9 items-center justify-center rounded-full"
        >
          <UserDropdown />
        </GlassPiece>
        {isWindows && !isFullscreen && <div className="w-[122px]" />}
        {isLinux && !isFullscreen && <div className="w-[94px]" />}
      </div>
    </header>
  )
}
