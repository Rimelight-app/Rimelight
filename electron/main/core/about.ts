import os from 'node:os'
import { ipcMain } from 'electron'
import { type AppVersions, IpcChannels } from '../../preload/types'
import { mainWindow } from '../window'
import { testBuild } from './test-build'

/**
 * Settings → About (0.6.7) replaced the native "About" message box. The
 * renderer can't read these versions itself; this is a fixed, read-only
 * answer: no host name, user name, path or anything the renderer passes in.
 */
export function appVersions(): AppVersions {
  return {
    electron: process.versions.electron ?? '',
    chromium: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    test: testBuild,
    os: { type: os.type(), arch: os.arch(), release: os.release() },
  }
}

export function initAboutIpc() {
  ipcMain.removeHandler(IpcChannels.AppVersions)
  ipcMain.handle(IpcChannels.AppVersions, () => appVersions())
}

/** The app menu's "About Rimelight": Settings → About in the window. */
export function openAboutInApp() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.show()
  mainWindow.focus()
  mainWindow.webContents.send(IpcChannels.OpenAbout)
}
