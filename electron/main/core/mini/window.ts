import { release } from 'node:os'
import { is, platform } from '@electron-toolkit/utils'
import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'path'
import { palette } from '../../../../src/design/tokens'
import {
  MINI_CHANNEL,
  type MiniAbilities,
  type MiniCommand,
  type MiniSettings,
  type MiniToPage,
} from '../../../preload/mini-types'
import { MINI_TITLE } from '../desktop'
import { clickToken, showQuietly } from '../desktop/x11'
import { appIcon } from '../icon'
import {
  type Rect,
  readCommand,
  readWindowEvent,
  SMALLEST,
  sizeOf,
  snap,
} from './rules'

/**
 * How the small window lives on this desktop:
 *  - windows, x11: a second window of the app that is always on top;
 *  - helper: the same in a program of its own that runs as an X11 program,
 *    because a Wayland window can't be kept on top (GNOME, KDE);
 *  - hyprland: a window of the app that Hyprland itself keeps on top;
 *  - plain: a normal window, where none of that worked.
 */
export type MiniKind = 'windows' | 'x11' | 'helper' | 'hyprland' | 'plain'

/** Windows 11 and GNOME; Windows 10 (before build 22000) has square ones. */
const CORNERS =
  platform.isWindows && Number(release().split('.')[2]) < 22000 ? 0 : 8

export const abilitiesOf = (
  kind: MiniKind,
  corners = CORNERS,
): MiniAbilities => ({
  onTop: kind !== 'plain',
  snap: kind === 'windows' || kind === 'x11' || kind === 'helper',
  workspaces: platform.isLinux && kind !== 'plain',
  ownDrag: kind !== 'hyprland' && kind !== 'plain',
  ownResize: kind === 'hyprland',
  corners,
})

/** Electron only reads colours written with commas; it takes any other for
 * white, and that showed when the window came and while it grew. */
const PAGE = palette.page.replaceAll(' ', ', ')

/** The page draws its first state before it is shown, but not for ever. */
const PAGE_MS = 1500
/** XWayland's pointer can be a step behind while the window moves. */
const SETTLE_MS = 40
const SAVE_MS = 300

export type MiniTold = {
  /** `token`: GNOME's proof of the click, for getting the main window back. */
  command: (command: MiniCommand, token?: string) => void
  shown: () => void
  /** Moved or resized by hand. */
  bounds: (bounds: Rect) => void
  /** The page's own handles (Hyprland). */
  resize: (size: { width: number; height: number }) => void
  closed: () => void
}

export type MiniWindow = ReturnType<typeof openMiniWindow>

export function openMiniWindow({
  kind,
  bounds,
  settings,
  corners,
  told,
}: {
  kind: MiniKind
  bounds: Rect
  settings: MiniSettings
  corners?: number
  told: MiniTold
}) {
  const abilities = abilitiesOf(kind, corners)
  let now = settings
  const above = abilities.ownDrag
  const win = new BrowserWindow({
    ...bounds,
    // Hyprland knows the window by it, so it is there from the start.
    title: MINI_TITLE,
    minWidth: SMALLEST.width,
    minHeight: SMALLEST.height,
    frame: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: above && settings.keepOnTop,
    skipTaskbar: true,
    show: false,
    backgroundColor: PAGE,
    icon: appIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/mini.cjs'),
      sandbox: true,
      // Nothing of the app's: not its sign-in, storage or cache.
      partition: 'mini',
      spellcheck: false,
    },
  })
  win.setMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())

  const query = process.env.RIMELIGHT_E2E === '1' ? { e2e: '1' } : undefined
  if (is.dev && process.env.ELECTRON_RENDERER_URL)
    win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/mini.html`)
  else win.loadFile(join(__dirname, '../renderer/mini.html'), { query })

  const send = (message: MiniToPage) => {
    if (!win.isDestroyed()) win.webContents.send(MINI_CHANNEL, message)
  }

  function applyPlace() {
    if (win.isDestroyed()) return
    if (above)
      // Windows needs the high level to stay above fullscreen apps.
      win.setAlwaysOnTop(now.keepOnTop, 'screen-saver')
    // Only counts once the window is there (tried on GNOME).
    if (platform.isLinux && above)
      win.setVisibleOnAllWorkspaces(now.allWorkspaces)
  }

  let asked = false
  async function show() {
    if (asked || win.isDestroyed()) return
    asked = true
    // The app somebody is typing in keeps the keyboard.
    if (kind === 'helper' || kind === 'x11')
      await showQuietly(
        win.getNativeWindowHandle(),
        win.getBackgroundColor(),
        () => {
          if (!win.isDestroyed()) win.showInactive()
        },
      ).catch(() => {})
    if (win.isDestroyed()) return
    if (!win.isVisible()) win.showInactive()
    applyPlace()
    told.shown()
  }
  win.webContents.on('did-finish-load', () => {
    send({ abilities })
    setTimeout(show, PAGE_MS)
  })

  // The whole surface moves the window. A "drag here" area of Electron would
  // get no wheel and no double-click, so the page only says when, and the
  // place comes from the pointer. The size is set with every step: on screens
  // with different scales a window that is only moved grows.
  let drag: { dx: number; dy: number; width: number; height: number } | null =
    null
  let settle: ReturnType<typeof setTimeout> | undefined
  function follow(p = screen.getCursorScreenPoint()) {
    if (!drag || win.isDestroyed()) return
    const { dx, dy, width, height } = drag
    const free = { x: p.x - dx, y: p.y - dy, width, height }
    const to = now.snap
      ? snap(free, screen.getDisplayNearestPoint(p).workArea)
      : free
    win.setBounds({ ...to, x: Math.round(to.x), y: Math.round(to.y) })
  }

  const listen = (event: Electron.IpcMainEvent, message: unknown) => {
    if (win.isDestroyed() || event.sender !== win.webContents) return
    const command = readCommand(message)
    if (command) {
      if (command.do === 'back' && kind === 'helper')
        clickToken().then(
          (token) => told.command(command, token),
          () => told.command(command),
        )
      else told.command(command)
      return
    }
    const e = readWindowEvent(message)
    if (!e) return
    if (e.window === 'ready') show()
    else if (e.window === 'resize') {
      const size = abilities.ownResize && sizeOf(e)
      if (size) told.resize(size)
    } else if (!abilities.ownDrag) return
    else if (e.window === 'drag') {
      clearTimeout(settle)
      const { width, height } = win.getBounds()
      drag = { dx: e.x, dy: e.y, width, height }
      follow()
    } else if (drag) {
      clearTimeout(settle)
      if (e.window === 'dropped' && platform.isLinux) {
        // The event itself knows best where that was: XWayland's pointer may
        // still be on its way there, or already somewhere else.
        follow({ x: e.x, y: e.y })
        drag = null
        return
      }
      follow()
      const dropped = e.window === 'dropped'
      settle = setTimeout(() => {
        follow()
        if (dropped) drag = null
      }, SETTLE_MS)
    }
  }
  ipcMain.on(MINI_CHANNEL, listen)

  let save: ReturnType<typeof setTimeout> | undefined
  const moved = () => {
    clearTimeout(save)
    save = setTimeout(() => {
      if (!win.isDestroyed()) told.bounds(win.getBounds())
    }, SAVE_MS)
  }
  win.on('resize', moved)
  win.on('move', moved)
  win.on('close', () => {
    if (asked) told.bounds(win.getBounds())
  })
  win.on('closed', () => {
    clearTimeout(save)
    clearTimeout(settle)
    ipcMain.removeListener(MINI_CHANNEL, listen)
    told.closed()
  })

  return {
    win,
    send,
    apply(next: MiniSettings) {
      const { keepOnTop, allWorkspaces } = now
      now = next
      if (!win.isDestroyed() && win.isVisible())
        if (
          next.keepOnTop !== keepOnTop ||
          next.allWorkspaces !== allWorkspaces
        )
          applyPlace()
    },
    place(to: Rect) {
      if (!win.isDestroyed()) win.setBounds(to)
    },
    close() {
      if (!win.isDestroyed()) win.close()
    },
  }
}
