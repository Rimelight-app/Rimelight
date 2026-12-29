import { devtools, subscribeWithSelector } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { createWithEqualityFn } from 'zustand/traditional'
import { IPlaylistsContext, PlaylistData } from '@/types/playlistsContext'

const usePlaylistsStore = createWithEqualityFn<IPlaylistsContext>()(
  subscribeWithSelector(
    devtools(
      immer((set) => ({
        playlistDialogState: false,
        data: {} as PlaylistData,
        setPlaylistDialogState: (dialogState) => {
          set((state) => {
            state.playlistDialogState = dialogState
          })
        },
        setData: (data) => {
          set((state) => {
            state.data = data
          })
        },
        removeSong: {
          confirmDialogState: false,
          setConfirmDialogState: (status) => {
            set((state) => {
              state.removeSong.confirmDialogState = status
            })
          },
          actionData: {
            playlistId: '',
            places: [],
            shown: [],
          },
          setActionData: (data) => {
            set((state) => {
              state.removeSong.actionData = data
            })
          },
        },
        alreadyThere: {
          open: false,
          question: null,
          ask: (question) => {
            set((state) => {
              state.alreadyThere.question = question
              state.alreadyThere.open = true
            })
          },
          close: () => {
            set((state) => {
              state.alreadyThere.open = false
            })
          },
        },
        removePlaylist: {
          confirmDialogState: false,
          setConfirmDialogState: (status) => {
            set((state) => {
              state.removePlaylist.confirmDialogState = status
            })
          },
          playlistId: '',
          setPlaylistId: (id) => {
            set((state) => {
              state.removePlaylist.playlistId = id
            })
          },
        },
      })),
      {
        name: 'playlists_store',
      },
    ),
  ),
)

export const usePlaylists = () => usePlaylistsStore((state) => state)

export const usePlaylistRemoveSong = () =>
  usePlaylistsStore((state) => state.removeSong)

export const usePlaylistAlreadyThere = () =>
  usePlaylistsStore((state) => state.alreadyThere)

export const useRemovePlaylist = () =>
  usePlaylistsStore((state) => state.removePlaylist)
