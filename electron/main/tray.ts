import { platform } from '@electron-toolkit/utils'
import { app, Menu, NativeImage, nativeImage, Tray } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import { productName } from '../../package.json'
import { isAway, onParked, showAgain } from './core/desktop'
import {
  getDisplaysMaxScaleFactor,
  getVariantForScaleFactor,
  NativeIconVariants,
} from './core/nativeIcons'
import { sendPlayerEvents } from './core/playerEvents'
import { playerState } from './core/playerState'
import { resourcesPath } from './core/resources'
import { mainWindow } from './window'

const traySpacer = Array.from({ length: 30 }).join(' ')

export let tray: Tray | null = null

function getTrayIconPath(size: number): string {
  return join(resourcesPath, 'assets', 'tray', `icon-${size}x${size}.png`)
}

function getTrayIcon(): NativeImage {
  let image: NativeImage

  if (platform.isLinux) {
    // Linux: Static tray icons
    // Use a single tray icon for Linux, as it does not support scale factors.
    // We choose the best icon based on the highest display scale factor.
    const scaleFactor = getDisplaysMaxScaleFactor()
    const variant = getVariantForScaleFactor(scaleFactor)
    const iconPath = getTrayIconPath(variant.size)
    const buffer = readFileSync(iconPath)

    image = nativeImage.createFromBuffer(buffer, {
      scaleFactor: 1.0,
      width: variant.size,
      height: variant.size,
    })
  } else {
    // Windows: one icon for every scale
    image = nativeImage.createEmpty()

    for (const variant of NativeIconVariants) {
      const iconPath = getTrayIconPath(variant.size)
      const buffer = readFileSync(iconPath)
      image.addRepresentation({
        buffer,
        width: variant.size,
        height: variant.size,
        scaleFactor: variant.scaleFactor,
      })
    }
  }

  return image
}

export function createTray() {
  const trayIcon = getTrayIcon()
  tray = new Tray(trayIcon)

  tray.setToolTip(productName)

  updateTray()
  onParked(() => updateTray())

  tray.on('click', () => {
    tray?.popUpContextMenu()
  })
}

export function updateTray(title?: string) {
  if (!mainWindow || !tray) return
  // A refresh may come while the app closes: the icon or the window is gone
  // by then, and touching them ended in an error message (0.7.5).
  if (mainWindow.isDestroyed() || tray.isDestroyed()) return

  const away = isAway(mainWindow)
  const trayTooltip = title ?? mainWindow.title

  const { isPlaying, hasPrevious, hasNext, hasSonglist } = playerState.value()

  const contextMenu = Menu.buildFromTemplate([
    {
      label: productName + traySpacer,
      ...(trayTooltip !== productName ? { sublabel: trayTooltip } : {}),
      type: 'normal',
      enabled: false,
    },
    {
      type: 'separator',
    },
    {
      label: 'Previous',
      type: 'normal',
      enabled: hasPrevious,
      click: () => {
        sendPlayerEvents('skipBackwards')
      },
    },
    {
      label: isPlaying ? 'Pause' : 'Play',
      type: 'normal',
      enabled: hasSonglist,
      click: () => {
        sendPlayerEvents('togglePlayPause')
      },
    },
    {
      label: 'Next',
      type: 'normal',
      enabled: hasNext,
      click: () => {
        sendPlayerEvents('skipForward')
      },
    },
    {
      type: 'separator',
    },
    {
      label: away ? 'Show' : 'Hide',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return

        if (away) showAgain(mainWindow)
        else mainWindow.hide()

        updateTray()
      },
    },
    {
      label: 'Quit',
      // Like every other way to quit: the queue and the place are saved and
      // the server hears that playback stopped (until 0.7.5 it didn't).
      click: () => app.quit(),
    },
  ])

  tray.setToolTip(trayTooltip)
  tray.setContextMenu(contextMenu)
}
