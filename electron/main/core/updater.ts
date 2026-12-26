import { BrowserWindow, ipcMain } from 'electron'
import electronUpdater from 'electron-updater'
import { IpcChannels } from '../../preload/types'
import { testBuild } from './test-build'

const { autoUpdater } = electronUpdater

let updateWindow: BrowserWindow | null = null

export function setUpdaterWindow(window: BrowserWindow | null) {
  updateWindow = window
}

/** Closing the app in the middle of a download: nobody is left to tell. */
function tell(channel: IpcChannels, payload?: unknown) {
  if (updateWindow && !updateWindow.isDestroyed())
    updateWindow.webContents.send(channel, payload)
}

export function initAutoUpdater() {
  // A test build never offers, downloads or installs an update.
  if (testBuild) {
    ipcMain.handle(IpcChannels.CheckForUpdates, () => null)
    return
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.forceDevUpdateConfig = false

  // IPC Handlers
  ipcMain.handle(IpcChannels.CheckForUpdates, async () => {
    try {
      const result = await autoUpdater.checkForUpdates()
      if (!result) return null
      // Send plain data only: the full result also carries a cancellation
      // token and a download promise, which cannot cross IPC.
      return {
        isUpdateAvailable: result.isUpdateAvailable,
        updateInfo: result.updateInfo,
        versionInfo: result.versionInfo,
      }
    } catch (e) {
      console.error('Failed to check for updates:', e)
      return null
    }
  })

  ipcMain.on(IpcChannels.DownloadUpdate, () => {
    // A failure is told by the 'error' event below.
    autoUpdater.downloadUpdate().catch(() => undefined)
  })

  ipcMain.on(IpcChannels.QuitAndInstall, () => {
    autoUpdater.quitAndInstall()
  })

  // Updater Events
  autoUpdater.on('checking-for-update', () => {
    // Optional: notify renderer if needed
  })

  autoUpdater.on('update-available', (info) => {
    tell(IpcChannels.UpdateAvailable, info)
  })

  autoUpdater.on('update-not-available', () => {
    tell(IpcChannels.UpdateNotAvailable)
  })

  autoUpdater.on('error', (err) => {
    tell(IpcChannels.UpdateError, err.message)
  })

  autoUpdater.on('download-progress', (progressObj) => {
    tell(IpcChannels.DownloadProgress, progressObj)
  })

  autoUpdater.on('update-downloaded', (info) => {
    tell(IpcChannels.UpdateDownloaded, info)
  })
}
