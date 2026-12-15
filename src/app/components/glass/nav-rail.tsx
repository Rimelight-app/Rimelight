import {
  ChartColumnBig,
  House,
  LibraryBig,
  type LucideIcon,
  Radio,
  Search,
  Settings,
} from 'lucide-react'
import { useRef } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import CommandMenu from '@/app/components/command/command-menu'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'
import { useAppSettings } from '@/store/app.store'

const iconProps = { className: 'size-[19px]', strokeWidth: 1.6 }

function RailButton({
  icon: Icon,
  label,
  active = false,
  to,
  onClick,
  liquid = false,
}: {
  icon: LucideIcon
  label: string
  active?: boolean
  to?: string
  onClick?: () => void
  liquid?: boolean
}) {
  const className = liquid
    ? // Liquid Glass (0.7.0): round fills on the glass rail, concentric
      // with it (rail radius 28 − padding 8 = 20).
      cn(
        'lg-press relative flex size-10 items-center justify-center rounded-full',
        'text-white/70 transition-[color,background-color,transform] duration-200 ease-out',
        'hover:text-white hover:bg-[--lg-fill-hover]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
        active &&
          'text-white bg-[--lg-fill-active] hover:bg-[--lg-fill-active]',
      )
    : cn(
        'relative flex size-10 items-center justify-center rounded-[14px]',
        'text-white/55 transition-[color,background-color,transform] duration-200 ease-out',
        'hover:text-white/90 hover:bg-white/[0.07] active:scale-95',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
        active && 'text-white bg-white/[0.11]',
      )

  const content = (
    <>
      <Icon {...iconProps} />
      <span className="sr-only">{label}</span>
    </>
  )

  return (
    <SimpleTooltip text={label} side="right" delay={300}>
      {to ? (
        <Link
          to={to}
          className={className}
          aria-current={active ? 'page' : undefined}
        >
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={className}>
          {content}
        </button>
      )}
    </SimpleTooltip>
  )
}

export function NavRail() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { openDialog, setOpenDialog } = useAppSettings()

  useHotkeys('mod+comma', () => setOpenDialog(!openDialog))

  const isHome = pathname === ROUTES.LIBRARY.HOME
  const isLibrary = pathname.startsWith('/library')

  const ref = useRef<HTMLElement>(null)
  const mode = useGlass(ref, { thickness: 'bar' })
  const liquid = mode !== 'off'

  return (
    <nav
      ref={ref}
      className={cn(
        liquid
          ? cn(glassClass(mode, 'bar'), 'rounded-full')
          : 'glass-panel rounded-[20px]',
        'fixed z-30 left-3 w-[--rail-width]',
        'top-[--header-height] bottom-[--player-height]',
        'flex flex-col items-center justify-between py-2',
      )}
    >
      <div className="flex flex-col items-center gap-1">
        <RailButton
          icon={House}
          label={t('sidebar.home')}
          to={ROUTES.LIBRARY.HOME}
          active={isHome}
          liquid={liquid}
        />
        <RailButton
          icon={Search}
          label={t('sidebar.search')}
          to={ROUTES.SEARCH}
          active={pathname === ROUTES.SEARCH}
          liquid={liquid}
        />
        <RailButton
          icon={LibraryBig}
          label={t('sidebar.library')}
          to={ROUTES.LIBRARY.ALBUMS}
          active={isLibrary}
          liquid={liquid}
        />
        <div className="my-1 h-px w-6 bg-white/10" />
        <RailButton
          icon={Radio}
          label={t('rimelight.nowPlaying.nav')}
          to={ROUTES.NOW_PLAYING}
          active={pathname === ROUTES.NOW_PLAYING}
          liquid={liquid}
        />
        <RailButton
          icon={ChartColumnBig}
          label={t('rimelight.statsNav')}
          to={ROUTES.STATS}
          active={pathname === ROUTES.STATS}
          liquid={liquid}
        />
      </div>
      <RailButton
        icon={Settings}
        label={t('settings.label')}
        onClick={() => setOpenDialog(true)}
        liquid={liquid}
      />

      {/* Search dialog lives here; its own trigger is hidden. */}
      <CommandMenu showTrigger={false} />
    </nav>
  )
}
