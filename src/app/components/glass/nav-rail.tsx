import {
  ChartColumnBig,
  House,
  LibraryBig,
  type LucideIcon,
  Radio,
  Search,
  Settings,
} from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { Link, useLocation } from 'react-router-dom'
import CommandMenu from '@/app/components/command/command-menu'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import { loadSettings } from '@/app/components/settings/load'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useReducedMotion } from '@/app/hooks/use-reduced-motion'
import { curve, times } from '@/design/tokens'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'
import { shortcuts } from '@/shortcuts'
import { useAppSettings } from '@/store/app.store'

const iconProps = { className: 'size-[19px]', strokeWidth: 1.6 }

function RailButton({
  icon: Icon,
  label,
  active = false,
  to,
  onClick,
  onNear,
  liquid = false,
}: {
  icon: LucideIcon
  label: string
  active?: boolean
  to?: string
  onClick?: () => void
  /** The pointer or the keyboard has come to it. */
  onNear?: () => void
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
        active && 'text-white hover:bg-transparent',
      )
    : cn(
        'relative flex size-10 items-center justify-center rounded-[14px]',
        'text-white/55 transition-[color,background-color,transform] duration-200 ease-out',
        'hover:text-white/90 hover:bg-white/[0.07] active:scale-95',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
        active && 'text-white hover:bg-transparent',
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
        <button
          type="button"
          onClick={onClick}
          onPointerEnter={onNear}
          onFocus={onNear}
          className={className}
        >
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

  useHotkeys(shortcuts.settings.keys, () => setOpenDialog(!openDialog))

  const isHome = pathname === ROUTES.LIBRARY.HOME
  const isLibrary = pathname.startsWith('/library')

  const group = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const still = useReducedMotion()
  const motion = useRef<Animation>(undefined)
  // A new route can interrupt the last glide. Read its displayed transform
  // before cancelling, and leave the underlying style at the destination.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname selects the active link
  useLayoutEffect(() => {
    const parent = group.current
    const fill = marker.current
    if (!parent || !fill) return
    const current = parent.querySelector<HTMLElement>('[aria-current="page"]')
    const visible = !fill.hidden && !!fill.style.transform
    fill.hidden = !current
    if (!current) {
      motion.current?.cancel()
      return
    }
    const y = current.offsetTop
    const from = visible
      ? new DOMMatrixReadOnly(getComputedStyle(fill).transform)
      : null
    motion.current?.cancel()
    const target = `translateY(${y}px)`
    fill.style.transform = target
    if (!still && from && Math.abs(from.m42 - y) > 0.5) {
      const divider = parent.querySelector<HTMLElement>('[data-rail-divider]')
      const split = divider
        ? divider.offsetTop - fill.offsetHeight / 2
        : Infinity
      const crosses =
        Math.min(from.m42, y) < split && Math.max(from.m42, y) >= split
      const adjacent = Math.abs(y - from.m42) <= fill.offsetHeight + 5
      const frames: Keyframe[] = crosses
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            {
              transform: from.toString(),
              easing: adjacent ? curve('enter') : curve('settle'),
            },
            ...(adjacent
              ? [
                  {
                    transform: `translateY(${from.m42 + (y - from.m42) * 0.65}px) scaleY(1.06)`,
                    offset: 0.4,
                    easing: curve('settle'),
                  },
                ]
              : []),
            { transform: target },
          ]
      motion.current = fill.animate(frames, {
        duration: crosses ? times.markerRailFar : times.markerRail,
        easing: crosses ? 'ease-out' : 'linear',
      })
    }
    const observer = new ResizeObserver(() => {
      const next = `translateY(${current.offsetTop}px)`
      if (fill.style.transform === next) return
      motion.current?.cancel()
      fill.style.transform = next
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [pathname, still])

  const ref = useRef<HTMLElement>(null)
  const mode = useGlass(ref, { thickness: 'bar' })
  const liquid = mode !== 'off'

  return (
    <nav
      ref={ref}
      className={cn(
        liquid
          ? cn(glassClass(mode, 'bar'), 'lg-gutter rounded-full')
          : 'glass-panel rounded-[20px]',
        'fixed z-30 left-3 w-[--rail-width]',
        'top-[--header-height] bottom-[--player-height]',
        'flex flex-col items-center justify-between py-2',
      )}
    >
      {liquid && (
        <div aria-hidden className="lg-sample">
          <div className="lg-sample-view" />
        </div>
      )}
      <div ref={group} className="relative flex flex-col items-center gap-1">
        <span
          ref={marker}
          aria-hidden="true"
          className={cn(
            'cp-selection pointer-events-none absolute top-0 size-10',
            liquid
              ? 'rounded-full bg-[--lg-fill-active]'
              : 'rounded-[14px] bg-white/[0.11]',
          )}
        />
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
        <div data-rail-divider className="my-1 h-px w-6 bg-white/10" />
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
        onNear={loadSettings}
        liquid={liquid}
      />

      {/* Search dialog lives here; its own trigger is hidden. */}
      <CommandMenu />
    </nav>
  )
}
