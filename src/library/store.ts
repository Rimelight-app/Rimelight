import { create } from 'zustand'
import type { LibraryOpened } from '../../electron/preload/types'

export type Progress =
  | { kind: 'idle' }
  /** Asking what is new; likes, playlists and listens. */
  | { kind: 'checking' }
  /** A full read: `songs` of about `of` are here. */
  | { kind: 'reading'; songs: number; of: number }
  /** The server is scanning its files: its lists are changing. */
  | { kind: 'serverScans' }
  | { kind: 'failed' }

interface LibraryStatus {
  /** Whose library is open ("name@address"); null: none. */
  account: string | null
  /** Its name in every question to the main process. */
  lib: string | null
  /** What the last full read was made of; null: nothing yet. */
  state: LibraryOpened['state']
  songs: number
  /** Bytes on disk. */
  size: number
  progress: Progress
}

export const NO_LIBRARY: LibraryStatus = {
  account: null,
  lib: null,
  state: null,
  songs: 0,
  size: 0,
  progress: { kind: 'idle' },
}

/** The library on this computer: which one, and how it is doing. */
export const useLibraryStore = create<LibraryStatus>(() => NO_LIBRARY)

/** Complete and in use: pages read it instead of asking the server. */
export const isStored = () =>
  (useLibraryStore.getState().state?.checkedAt ?? 0) > 0
