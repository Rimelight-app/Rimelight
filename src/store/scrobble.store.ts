import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PendingListen } from '@/service/scrobble-rules'

export type ScrobbleKind = 'nowPlaying' | 'listen'
export type ScrobbleStatus = 'sent' | 'queued' | 'failed'

export interface ScrobbleLogEntry {
  id: string
  title: string
  artist: string
  kind: ScrobbleKind
  status: ScrobbleStatus
  at: number
}

interface ScrobbleState {
  enabled: boolean
  setEnabled: (value: boolean) => void
  log: ScrobbleLogEntry[]
  addLog: (entry: ScrobbleLogEntry) => void
  /** Of every account; scrobble-rules.ts says whose go out. */
  pending: PendingListen[]
}

/** Scrobble preferences, a short activity log and listens waiting to be sent. */
export const useScrobbleStore = create<ScrobbleState>()(
  persist(
    (set) => ({
      enabled: true,
      setEnabled: (enabled) => set({ enabled }),
      log: [],
      addLog: (entry) => set((s) => ({ log: [entry, ...s.log].slice(0, 15) })),
      pending: [],
    }),
    { name: 'clearplay_scrobble' },
  ),
)
