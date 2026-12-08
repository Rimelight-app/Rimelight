import { create } from 'zustand'
import { useAppStore } from '@/store/app.store'

type Prefill = { url: string; username: string }

/**
 * A restored backup's server, when no server is saved: Settings → Servers
 * opens its add-server form with the address and user name filled in (the
 * password is typed by hand). Nothing connects until it's submitted.
 */
export const useServerPrefill = create<{
  prefill: Prefill | null
  set: (p: Prefill | null) => void
}>()((set) => ({ prefill: null, set: (prefill) => set({ prefill }) }))

export function openServerPrefill(p: Prefill) {
  useServerPrefill.getState().set(p)
  const { settings } = useAppStore.getState()
  settings.setCurrentPage('servers')
  settings.setOpenDialog(true)
}
