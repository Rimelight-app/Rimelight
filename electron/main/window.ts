import { is, platform } from '@electron-toolkit/utils'
import { BrowserWindow } from 'electron'
import { join } from 'path'
import { electron } from '../../package.json'
import { colorsState } from './core/colors'
import { updateDockMenu } from './core/dockMenu'
import { setupDownloads } from './core/downloads'
import { setupEvents, setupIpcEvents } from './core/events'
import { appIcon } from './core/icon'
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
    visualEffectState: 'followWindow',
    roundedCorners: true,
    frame: false,
    ...(platform.isWindows ? { titleBarOverlay } : {}),
    trafficLightPosition: { x: 15, y: 14 },
    icon: appIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: true,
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
  updateDockMenu()
  setupEvents(mainWindow)
  setupIpcEvents(mainWindow)
  setupMpvIpc(mainWindow)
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
        // RIMELIGHT_LENS=rim: the rim-only Liquid Glass filter (0.7.1, for
        // comparing on real hardware).
        ...(process.env.RIMELIGHT_LENS === 'rim' ? { lens: 'rim' } : {}),
      },
    })
  }
}
