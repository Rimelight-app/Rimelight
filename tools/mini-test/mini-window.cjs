// The small window. The same code runs in the program itself (Windows, X11,
// Hyprland) and in the helper (GNOME and others on Wayland).
const { BrowserWindow, ipcMain, screen } = require('electron')
const path = require('node:path')

const TITLE = 'Rimelight Mini Player'
const NEAR = 30
const GAP = 12

function snap({ x, y, width, height }, area) {
  const right = area.x + area.width - width
  const bottom = area.y + area.height - height
  if (Math.abs(x - area.x) < NEAR) x = area.x + GAP
  else if (Math.abs(right - x) < NEAR) x = right - GAP
  if (Math.abs(y - area.y) < NEAR) y = area.y + GAP
  else if (Math.abs(bottom - y) < NEAR) y = bottom - GAP
  return { x, y, width, height }
}

/**
 * kind: 'windows' | 'x11' | 'helper' | 'hyprland'
 * tell(name, value): events for the program that opened it.
 */
function openMini({ kind, bounds, tell }) {
  const ownDrag = kind !== 'hyprland'
  const win = new BrowserWindow({
    title: TITLE,
    ...bounds,
    minWidth: 200,
    minHeight: 64,
    frame: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: ownDrag,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#141218',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, backgroundThrottling: false },
  })
  if (ownDrag) win.setAlwaysOnTop(true, 'screen-saver')
  win.loadFile('mini.html', { query: { drag: ownDrag ? 'own' : 'region' } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  let shown = false
  const show = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    win.showInactive()
    // Only counts after the window is there (tried on GNOME).
    if (kind === 'helper' || kind === 'x11') win.setVisibleOnAllWorkspaces(true)
    tell('shown', win.getBounds())
  }
  win.once('ready-to-show', show)
  win.webContents.once('did-finish-load', () => setTimeout(show, 700))

  // Own dragging: the page says when, the place comes from the pointer.
  let drag = null
  let steps = 0
  const on = (event, name, value) => {
    if (win.isDestroyed() || event.sender !== win.webContents) return
    if (name === 'drag-start') {
      const p = screen.getCursorScreenPoint()
      const b = win.getBounds()
      // Where it was pressed, not where it is now: the first pixels count, too.
      drag = { dx: value.x, dy: value.y, width: b.width, height: b.height, from: p }
      steps = 0
    } else if (name === 'drag' && drag) {
      const p = screen.getCursorScreenPoint()
      const to = snap({ x: p.x - drag.dx, y: p.y - drag.dy, width: drag.width, height: drag.height },
        screen.getDisplayNearestPoint(p).workArea)
      steps++
      win.setBounds({ x: Math.round(to.x), y: Math.round(to.y), width: drag.width, height: drag.height })
    } else if (name === 'drag-end' && drag) {
      const b = win.getBounds()
      tell('dragged', { ...b, steps, sizeKept: b.width === drag.width && b.height === drag.height })
      drag = null
    } else tell(name, value)
  }
  ipcMain.on('mini', on)
  win.on('closed', () => {
    ipcMain.removeListener('mini', on)
    tell('closed')
  })
  win.on('resized', () => tell('resized', win.getBounds()))
  return {
    win,
    setPin(onTop) {
      if (!ownDrag) return
      if (onTop) win.setAlwaysOnTop(true, 'screen-saver')
      else win.setAlwaysOnTop(false)
      if (kind !== 'windows') win.setVisibleOnAllWorkspaces(onTop)
    },
    send: (name, value) => win.isDestroyed() || win.webContents.send('mini', name, value),
  }
}
module.exports = { openMini, snap, TITLE }
