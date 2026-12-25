import type { BrowserWindow } from 'electron'

/** After the page has loaded: how long the first picture may still take. */
export const SHOW_ANYWAY_MS = 700

/**
 * Shows a new window with its first picture, so nobody sees an empty one.
 *
 * On a Wayland desktop without a graphics chip Chromium often doesn't draw a
 * window that isn't shown yet: "ready-to-show" never comes and the app runs
 * without a window (0.7.5 too: 12 of 13 starts in sway). Then the loaded page
 * is the signal. Only for the first time: a window hidden in the tray stays
 * there.
 */
export function showWhenReady(window: BrowserWindow) {
  let shown = false
  window.once('show', () => {
    shown = true
  })
  window.on('ready-to-show', () => window.show())
  window.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      if (!shown && !window.isDestroyed()) window.show()
    }, SHOW_ANYWAY_MS)
  })
}
