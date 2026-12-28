import { is, platform } from '@electron-toolkit/utils'
import { BrowserWindow } from 'electron'
import { join } from 'path'
import { electron } from '../../package.json'
import { colorsState } from './core/colors'
import { setupDownloads } from './core/downloads'
import { setupEvents, setupIpcEvents } from './core/events'
import { appIcon } from './core/icon'
import { setupMiniIpc } from './core/mini'
import { setupMpvIpc } from './core/mpv/engine'
import { playerState } from './core/playerState'
import { titleBarOverlay } from './core/titleBarOverlay'
import { setUpdaterWindow } from './core/updater'
import { StatefulBrowserWindow } from './core/windowPosition'
import { createTray } from './tray'

export let mainWindow: BrowserWindow | null = null

const { defaultWidth, defaultHeight, defaultBgColor } = electron.window

export function createWindow(): void {
  const backgroundColor = colorsState.get('bgColor') ?? defaultBgColor

  mainWindow = new StatefulBrowserWindow({
    width: defaultWidth,
    height: defaultHeight,
    minWidth: defaultWidth,
    minHeight: defaultHeight,
    backgroundColor,
    supportMaximize: true,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    roundedCorners: true,
    frame: false,
    ...(platform.isWindows ? { titleBarOverlay } : {}),
    icon: appIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      spellcheck: false,
    },
  })

  // set initial state
  playerState.setAll({
    isPlaying: false,
    hasSonglist: false,
    hasPrevious: false,
    hasNext: false,
  })

  createTray()
  setupEvents(mainWindow)
  setupIpcEvents(mainWindow)
  setupMpvIpc(mainWindow)
  setupMiniIpc(mainWindow)
  setupDownloads(mainWindow)
  setUpdaterWindow(mainWindow)

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), {
      hash: '/',
      // The automated UI tests (tools/dev-rig/e2e.mjs) set RIMELIGHT_E2E;
      // RIMELIGHT_FPS=1 shows a small frame-rate readout (for testing speed
      // on a real computer).
      query: {
        ...(process.env.RIMELIGHT_E2E === '1' ? { e2e: '1' } : {}),
        ...(process.env.RIMELIGHT_FPS === '1' ? { fps: '1' } : {}),
      },
    })
  }
}
