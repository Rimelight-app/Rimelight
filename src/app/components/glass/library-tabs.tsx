import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { GlassPiece } from '@/app/components/liquid/glass-piece'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'

const tabs = [
  { label: 'sidebar.albums', route: ROUTES.LIBRARY.ALBUMS },
  { label: 'sidebar.artists', route: ROUTES.LIBRARY.ARTISTS },
  { label: 'sidebar.songs', route: ROUTES.LIBRARY.SONGS },
  { label: 'sidebar.playlists', route: ROUTES.LIBRARY.PLAYLISTS },
  { label: 'sidebar.favorites', route: ROUTES.LIBRARY.FAVORITES },
  { label: 'sidebar.genres', route: ROUTES.LIBRARY.GENRES },
]

/** Segmented control shown in the header on library pages. */
export function LibraryTabs() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const liquid = useIsLiquid()

  if (!pathname.startsWith('/library')) return null

  // Liquid Glass (0.7.0): a glass capsule; the tabs on it are fills.
  if (liquid)
    return (
      <GlassPiece
        thickness="thin"
        className="electron-no-drag flex h-9 items-center gap-0.5 rounded-full p-[3px]"
      >
        {tabs.map((tab) => {
          const active = pathname.startsWith(tab.route)
          return (
            <Link
              key={tab.route}
              to={tab.route}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'lg-press inline-flex h-[30px] items-center rounded-full px-3.5 text-[13px] font-medium outline-none',
                'text-white/70 transition-colors duration-200 hover:text-white',
                'focus-visible:ring-2 focus-visible:ring-white/70',
                active
                  ? 'bg-[--lg-fill-active] text-white'
                  : 'hover:bg-[--lg-fill-hover]',
              )}
            >
              {t(tab.label)}
            </Link>
          )
        })}
      </GlassPiece>
    )

  // The bar's corners are 10 px and the tabs sit 1 px of border and 2 px of
  // padding inside it, so theirs are 7 px: both arcs share a centre and the
  // gap is even all the way round (0.7.5; the tabs were full pills).
  return (
    <div className="glass-chip electron-no-drag flex items-center gap-0.5 rounded-[10px] p-0.5">
      {tabs.map((tab) => {
        const active = pathname.startsWith(tab.route)
        return (
          <Link
            key={tab.route}
            to={tab.route}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'px-3.5 h-7 inline-flex items-center rounded-[7px] text-[13px] font-medium outline-none',
              'focus-visible:ring-2 focus-visible:ring-white/70',
              'text-white/55 transition-colors duration-200 hover:text-white/90',
              active && 'bg-white/[0.12] text-white',
            )}
          >
            {t(tab.label)}
          </Link>
        )
      })}
    </div>
  )
}
