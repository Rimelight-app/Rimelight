import fs from 'node:fs'
import { app, BrowserWindow, type DownloadItem, ipcMain } from 'electron'
import { download } from 'electron-dl'
import { IpcChannels } from '../../preload/types'

export interface IDownloadPayload {
  url: string
  fileId: string
}

/** Words instead of music: the server says what is wrong ("not found"). */
const isWords = (mimeType: string) => /json|xml|html/i.test(mimeType)

/** A line that breaks is picked up again this often, then it has failed. */
const TRIES = 3

/**
 * electron-dl 5 goes on with a broken download at once and for ever: with the
 * server away that was 360 requests a second until it was back (seen in the
 * last look before 0.8.0; electron-dl 4 in 0.7.5 waited for ever instead).
 */
function giveUpInTime(item: DownloadItem) {
  // Not from inside its own events: Chromium doesn't allow that.
  const giveUp = () => setTimeout(() => item.cancel(), 0)
  if (isWords(item.getMimeType())) {
    giveUp()
    return
  }
  let broken = 0
  item.on('updated', (_, state) => {
    if (state === 'interrupted' && ++broken > TRIES) giveUp()
  })
}

export function setupDownloads(window: BrowserWindow | null) {
  ipcMain.on(
    IpcChannels.HandleDownloads,
    async (_, payload: IDownloadPayload) => {
      if (!window) return

      const { url, fileId } = payload
      // The window may be gone when a long one ends.
      const tell = (channel: IpcChannels) => {
        if (!window.isDestroyed()) window.webContents.send(channel, fileId)
      }

      try {
        const downloadsPath = app.getPath('downloads')

        await download(window, url, {
          directory: downloadsPath,
          onStarted: giveUpInTime,
          onCompleted: ({ mimeType, path }) => {
            if (!isWords(mimeType)) {
              tell(IpcChannels.DownloadCompleted)
              return
            }
            // So short that it was there before it could be cancelled.
            fs.rm(path, { force: true }, () => {})
            tell(IpcChannels.DownloadFailed)
          },
        })
      } catch {
        tell(IpcChannels.DownloadFailed)
      }
    },
  )
}
