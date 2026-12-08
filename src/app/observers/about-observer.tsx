import { useEffect } from 'react'
import { openSettingsAbout } from '@/store/app.store'
import { isDesktop } from '@/utils/desktop'

/** The app menu's "About Rimelight" (main process) opens Settings → About. */
export function AboutObserver() {
  useEffect(() => {
    if (!isDesktop()) return
    return window.api?.onOpenAbout?.(openSettingsAbout)
  }, [])

  return null
}
