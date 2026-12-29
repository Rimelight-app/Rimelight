import type { ISong } from './responses/song'

export interface PlaylistData {
  id: string
  name: string
  comment: string
  public: boolean
}

interface RemoveSongFromPlaylistData {
  playlistId: string
  /** The places to remove, in `shown`. */
  places: number[]
  /** The ids of the list those places were taken from. */
  shown: string[]
}

interface RemoveSong {
  confirmDialogState: boolean
  setConfirmDialogState: (status: boolean) => void
  actionData: RemoveSongFromPlaylistData
  setActionData: (data: RemoveSongFromPlaylistData) => void
}

interface RemovePlaylist {
  confirmDialogState: boolean
  setConfirmDialogState: (status: boolean) => void
  playlistId: string
  setPlaylistId: (id: string) => void
}

/** Songs on their way into a playlist: all that is needed of them. */
export type SongToAdd = Pick<ISong, 'id' | 'title'>

/** Some of these songs are in the playlist already: what now? */
interface AlreadyThereQuestion {
  playlist: { id: string; name: string }
  songs: SongToAdd[]
  /** How many of them are in it. */
  there: number
  /** Those that aren't. */
  others: SongToAdd[]
  add: (songs: SongToAdd[]) => void
}

interface AlreadyThere {
  open: boolean
  /** Stays while the window closes. */
  question: AlreadyThereQuestion | null
  ask: (question: AlreadyThereQuestion) => void
  close: () => void
}

export interface IPlaylistsContext {
  alreadyThere: AlreadyThere
  playlistDialogState: boolean
  setPlaylistDialogState: (state: boolean) => void
  data: PlaylistData
  setData: (data: PlaylistData) => void
  removeSong: RemoveSong
  removePlaylist: RemovePlaylist
}
