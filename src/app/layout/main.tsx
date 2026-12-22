import { Location, Outlet, useLocation } from 'react-router-dom'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { useMainScroll } from '@/app/hooks/use-main-scroll'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { cn } from '@/lib/utils'

export function MainRoutes() {
  const { pathname } = useLocation() as Location
  const liquid = useIsLiquid()

  useMainScroll()

  return (
    <main className="flex h-full">
      <ScrollArea id="main-scroll-area" className="w-full bg-transparent">
        {/* Keyed so each page gets a short fade-in when you navigate. */}
        <div key={pathname} className={cn('cp-page-in', liquid && 'lg-page')}>
          <Outlet />
        </div>
      </ScrollArea>
    </main>
  )
}
