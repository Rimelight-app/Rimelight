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

export interface IPlaylistsContext {
  playlistDialogState: boolean
  setPlaylistDialogState: (state: boolean) => void
  data: PlaylistData
  setData: (data: PlaylistData) => void
  removeSong: RemoveSong
  removePlaylist: RemovePlaylist
}
