import { create } from 'zustand'

/**
 * Settings → About → Performance info (0.7.1). Never saved: the frame-rate
 * overlay is off again after a restart (unless RIMELIGHT_FPS=1), and nothing
 * here is part of the settings backup.
 */
type TraceState =
  | { status: 'idle' }
  | { status: 'recording'; until: number }
  | { status: 'saved'; file: string }
  | { status: 'failed'; error: string }

interface PerfStore {
  overlay: boolean
  setOverlay: (on: boolean) => void
  trace: TraceState
  recordTrace: () => Promise<void>
}

export const usePerfStore = create<PerfStore>()((set, get) => ({
  overlay: new URLSearchParams(window.location.search).get('fps') === '1',
  setOverlay: (overlay) => set({ overlay }),
  trace: { status: 'idle' },
  recordTrace: async () => {
    const api = window.api?.perf
    if (!api || get().trace.status === 'recording') return
    set({ trace: { status: 'recording', until: Date.now() + 10_000 } })
    try {
      const file = await api.recordTrace()
      set({ trace: { status: 'saved', file } })
    } catch (e) {
      set({ trace: { status: 'failed', error: String(e).slice(0, 200) } })
    }
  },
}))
