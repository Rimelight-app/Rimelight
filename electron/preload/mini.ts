import { contextBridge, ipcRenderer } from 'electron'
import { MINI_CHANNEL, type MiniToPage, type MiniWindowApi } from './mini-types'

/** All that the mini player's page can do outside of itself. */
const mini: MiniWindowApi = {
  on: (listener) => {
    ipcRenderer.on(MINI_CHANNEL, (_, message: MiniToPage) => listener(message))
  },
  send: (message) => ipcRenderer.send(MINI_CHANNEL, message),
}

contextBridge.exposeInMainWorld('mini', mini)
