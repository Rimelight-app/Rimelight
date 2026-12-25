// Must stay the first import: it moves the ClearPlay data folder before any
// store or the single-instance lock reads it.
import './core/migrate-user-data'
import { electronApp, optimizer, platform } from '@electron-toolkit/utils'
import { app } from 'electron'
import { initAboutIpc } from './core/about'
import { setKeepAwake } from './core/keep-awake'
import { initLibraryIpc } from './core/library'
import { initLocalLibrary } from './core/local-library'
import { createAppMenu } from './core/menu'
import { decideEngineAtLaunch } from './core/mpv/config'
import { mpvEngine } from './core/mpv/engine'
import { initPerfIpc, traceAtStartIfAsked } from './core/perf'
import { initProgressFileIpc } from './core/progress-file'
import { initSettingsBackupIpc } from './core/settings-backup'
import { initSignInsIpc } from './core/sign-ins'
import { TEST_APP_ID, testBuild } from './core/test-build'
import { initAutoUpdater } from './core/updater'
import { createWindow, mainWindow } from './window'

export let isQuitting = false

const currentDesktop = process.env.XDG_CURRENT_DESKTOP ?? ''

if (platform.isLinux && currentDesktop.toLowerCase().includes('gnome')) {
  process.env.XDG_CURRENT_DESKTOP = 'Unity'
}

// The audio engine is fixed for the session (see core/mpv/config.ts).
decideEngineAtLaunch()

const instanceLock = app.requestSingleInstanceLock()

if (!instanceLock) {
  app.quit()
} else {
  createAppMenu()
  initLocalLibrary()
  initLibraryIpc()
  initAboutIpc()
  initPerfIpc()
  initProgressFileIpc()
  initSignInsIpc()
  initSettingsBackupIpc()

  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return

    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    } else if (!mainWindow.isVisible()) {
      mainWindow.show()
    }

    mainWindow.focus()
  })

  app.whenReady().then(() => {
    // Same ID as ClearPlay (electron-builder appId): keeps taskbar pins,
    // notifications and the Windows installer's update-in-place working.
    electronApp.setAppUserModelId(
      testBuild ? TEST_APP_ID : 'com.tonihk00.clearplay',
    )

    initAutoUpdater()
    traceAtStartIfAsked()
    createWindow()
  })

  app.on('activate', function () {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow()
      return
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    } else if (!mainWindow.isVisible()) {
      mainWindow.show()
    }

    mainWindow.focus()
  })

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)

    window.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'F11') {
        event.preventDefault()
      }
    })
  })

  // Quitting: first close mpv (and give a held audio device back), at most
  // 1.5 s, and the sleep blocker; then quit for real. This runs in the first
  // before-quit, while the app still runs normally. (In will-quit, with every
  // window gone, the main loop could stop running tasks while it waited for
  // mpv: the app then never exited and kept its sleep blocker.)
  let mpvClosed = false
  let closingMpv = false
  app.on('before-quit', (event) => {
    isQuitting = true
    if (mpvClosed) return
    event.preventDefault()
    if (closingMpv) return
    closingMpv = true
    setKeepAwake(false, true)
    Promise.race([
      mpvEngine.shutdown().catch(() => {}),
      new Promise((r) => setTimeout(r, 1500)),
    ]).finally(() => {
      mpvClosed = true
      app.quit()
    })
  })

  app.on('window-all-closed', () => {
    if (!platform.isMacOS) {
      app.quit()
    }
  })
}
