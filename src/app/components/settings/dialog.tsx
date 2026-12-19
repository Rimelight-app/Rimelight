import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useGlassNode } from '@/app/components/liquid/use-glass'
import { Dialog, DialogContent, DialogTitle } from '@/app/components/ui/dialog'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import {
  Sidebar,
  SidebarContent,
  SidebarProvider,
} from '@/app/components/ui/sidebar'
import { cn } from '@/lib/utils'
import { useAppSettings } from '@/store/app.store'
import { SettingsBreadcrumb } from './breadcrumb'
import { SettingsOptions } from './options'
import { Pages } from './pages'

/**
 * The page on the right. Switching pages fades the new one in, like a page
 * change in the app (0.6.8); opening Settings doesn't (the sheet itself
 * fades in then).
 */
function SettingsPage() {
  const { currentPage } = useAppSettings()
  const [opened] = useState(currentPage)
  const switched = useRef(false)
  if (currentPage !== opened) switched.current = true
  return (
    <div
      key={currentPage}
      className={cn(
        'w-full h-full gap-4 px-6 pb-6 pt-1',
        switched.current && 'cp-settings-in',
      )}
    >
      <Pages />
    </div>
  )
}

export function SettingsDialog() {
  const { t } = useTranslation()
  const { openDialog, setOpenDialog } = useAppSettings()
  // Liquid Glass (follow-up 2): the window itself is a big piece of glass,
  // bending at its edges with the rainbow rim; what sits on it keeps its
  // frosted look.
  const [glassRef, glassClasses] = useGlassNode({ thickness: 'thick' })

  return (
    <Dialog open={openDialog} onOpenChange={setOpenDialog}>
      <DialogContent
        ref={glassRef}
        className={cn(
          'cp-settings-dialog overflow-hidden p-0 h-[500px] max-h-[600px] max-w-3xl 2xl:h-[600px] 2xl:max-h-[700px] 2xl:max-w-4xl',
          glassClasses && `${glassClasses} lg-settings`,
        )}
        overlayClassName="cp-settings-overlay"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">{t('settings.label')}</DialogTitle>
        <SidebarProvider className="min-h-full">
          <Sidebar
            collapsible="none"
            className="hidden md:flex w-56 border-r border-border bg-transparent"
          >
            <SidebarContent>
              <SettingsOptions />
            </SidebarContent>
          </Sidebar>
          <main className="flex flex-1 flex-col overflow-hidden">
            <SettingsBreadcrumb />
            <ScrollArea className="overflow-hidden">
              <SettingsPage />
            </ScrollArea>
          </main>
        </SidebarProvider>
      </DialogContent>
    </Dialog>
  )
}
