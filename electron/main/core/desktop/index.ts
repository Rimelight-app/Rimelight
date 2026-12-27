import { spawn } from 'node:child_process'
import { platform } from '@electron-toolkit/utils'
import { app, type BrowserWindow } from 'electron'
import { connectHyprland, type HyprWindow } from './hyprland'
import { clickToken } from './x11'

/**
 * Putting a window away and getting it back, on every desktop (0.8.1).
 *
 * Windows, X11, KDE and GNOME minimize a window when the app asks. Hyprland
 * doesn't: there it is parked the way Omarchy does it. GNOME minimizes it but
 * only gives it back for a real click (see showAgain).
 */

/** The mini player's window is found by its title from the outside. */
export const MINI_TITLE = 'Rimelight Mini Player'

export const hyprland = platform.isLinux ? connectHyprland(process.env) : null

/** This session's windows are Wayland's own, not X11's. */
export const onWayland =
  platform.isLinux &&
  Boolean(process.env.WAYLAND_DISPLAY) &&
  !process.argv.some((a) => /^--ozone-platform=x11$/.test(a))

/** Hyprland: where the main window was before it was parked. */
let parked: HyprWindow | null = null
const listeners = new Set<() => void>()
const setParked = (w: HyprWindow | null) => {
  if (parked === w) return
  parked = w
  for (const l of listeners) l()
}

/** Told when the window was parked or came back (the tray's menu shows it). */
export const onParked = (l: () => void) => {
  listeners.add(l)
}

/** Whether somebody can see it, or could with a click in the dock. */
export const isAway = (window: BrowserWindow) =>
  parked !== null || !window.isVisible() || window.isMinimized()

const ours = async () =>
  (await hyprland?.windows(process.pid))?.find((w) => w.title !== MINI_TITLE)

/** Out of the way, as the minimize button does it. */
export async function putAway(window: BrowserWindow) {
  if (window.isDestroyed()) return
  if (!hyprland) {
    window.minimize()
    return
  }
  const w = await ours()
  if (window.isDestroyed()) return
  if (w && !hyprland.isParked(w) && (await hyprland.park(w))) {
    // Its place on the screen: when it gets the keyboard again it is back.
    setParked(w)
    window.once('focus', () => setParked(null))
    return
  }
  // Already there, or it didn't work: the tray and a new start bring it back.
  if (!w || !hyprland.isParked(w)) window.hide()
}

/** What this program was started with and a second one needs, too. */
export const ownSwitches = () =>
  process.argv.filter((a) =>
    /^--(no-sandbox|disable-gpu|user-data-dir=)/.test(a),
  )

let asking = 0

/**
 * Back on the screen, with the keyboard, wherever it was.
 *
 * GNOME gives a minimized window back only with proof of a real click in a
 * window of this program (`token`, from the mini player's helper), or right
 * after one anywhere: a second start hands that proof over (second-instance
 * calls this again, without waiting for it a second time).
 */
export async function showAgain(window: BrowserWindow, token?: string) {
  if (window.isDestroyed()) return
  if (hyprland) {
    const was = parked
    const w = await ours()
    if (w && hyprland.isParked(w)) {
      await hyprland.unpark(w, was?.workspace ?? { id: 1, name: '1' })
      setParked(null)
      return
    }
    setParked(null)
  }
  const minimized = window.isMinimized()
  if (minimized && onWayland && !hyprland && Date.now() - asking > 1500) {
    asking = Date.now()
    const proof = token ?? (await clickToken().catch(() => null))
    if (proof && !window.isDestroyed()) {
      handOver(proof)
      // It didn't work (another desktop, no XWayland): a new window at least
      // comes back, though maybe somewhere else.
      setTimeout(() => {
        if (window.isDestroyed() || window.isFocused()) return
        const { width, height } = window.getBounds()
        window.hide()
        window.show()
        window.setSize(width, height)
        window.focus()
      }, 1200)
      return
    }
  }
  if (minimized) window.restore()
  window.show()
  window.focus()
}

/** Marks the second start as ours, not somebody's click on the icon. */
export const HAND_OVER = '--hand-over'

function handOver(token: string) {
  const child = spawn(
    process.execPath,
    [
      ...(app.isPackaged ? [] : [app.getAppPath()]),
      ...ownSwitches(),
      HAND_OVER,
    ],
    {
      stdio: 'ignore',
      detached: true,
      env: { ...process.env, XDG_ACTIVATION_TOKEN: token },
    },
  )
  child.on('error', () => {})
  child.unref()
}
