import { spawn } from 'node:child_process'
import { platform } from '@electron-toolkit/utils'
import { app, BrowserWindow } from 'electron'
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

/** What was asked for last, away or back. Coming back takes a moment on
 * GNOME; whoever puts the window away meanwhile wants it away. */
let wish = 0
let wanted: 'away' | 'back' | null = null
/** The wish somebody is working on, so that two clicks do it once. */
let coming = 0

/** Out of the way, as the minimize button does it. */
export async function putAway(window: BrowserWindow) {
  if (window.isDestroyed()) return
  const mine = ++wish
  wanted = 'away'
  arrived?.()
  if (!hyprland) {
    window.minimize()
    return
  }
  const w = await ours()
  if (window.isDestroyed() || mine !== wish) return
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

/** GNOME: waits for our second start to arrive (handedOver). */
let arrived: (() => void) | null = null
const ARRIVES_MS = 5000

const bring = (window: BrowserWindow) => {
  if (window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/**
 * Back on the screen, with the keyboard, wherever it was.
 *
 * GNOME gives a minimized window back only with proof of a real click in a
 * window of this program (`token`, from the mini player's helper), or right
 * after one anywhere: a second start hands that proof over.
 */
export async function showAgain(window: BrowserWindow, token?: string) {
  if (window.isDestroyed()) return
  if (coming !== 0 && coming === wish) return
  const mine = ++wish
  wanted = 'back'
  coming = mine
  try {
    await comeBack(window, () => mine !== wish, token)
  } finally {
    if (coming === mine) coming = 0
  }
}

/** `over`: it was put away again meanwhile. */
async function comeBack(
  window: BrowserWindow,
  over: () => boolean,
  token?: string,
) {
  if (hyprland) {
    const was = parked
    const w = await ours()
    if (over()) return
    if (w && hyprland.isParked(w)) {
      await hyprland.unpark(w, was?.workspace ?? { id: 1, name: '1' })
      setParked(null)
      return
    }
    setParked(null)
  }
  const minimized = window.isMinimized()
  // A window of ours that has the keyboard is proof enough.
  const known = BrowserWindow.getFocusedWindow() !== null
  if (minimized && onWayland && !hyprland && !known) {
    const wait = new Promise<void>((resolve) => {
      arrived = resolve
      setTimeout(resolve, ARRIVES_MS)
    })
    const proof = token ?? (await clickToken().catch(() => null))
    if (proof && !over()) {
      handOver(proof)
      await wait
    }
    arrived = null
  }
  if (over()) return
  bring(window)
  if (!minimized || !onWayland || hyprland) return
  if (!(await comesBack(window, over))) reappear(window)
}

/** Whether it has the keyboard before long. Coming out of the dock takes a
 * busy computer a moment, and a window that is on its way isn't lost. */
async function comesBack(window: BrowserWindow, over: () => boolean) {
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 100))
    if (over() || window.isDestroyed() || window.isFocused()) return true
  }
  return false
}

/** It didn't work (another desktop, no XWayland): a window that is new to the
 * desktop at least comes back, though maybe somewhere else. */
function reappear(window: BrowserWindow) {
  const { width, height } = window.getBounds()
  window.hide()
  window.show()
  window.focus()
  // It comes back larger by its shadow, and Electron doesn't notice: another
  // size and back. Twice, for a computer that is slow just then.
  for (const ms of [300, 1200]) {
    setTimeout(() => {
      if (!window.isDestroyed()) window.setSize(width + 1, height)
    }, ms)
    setTimeout(() => {
      if (!window.isDestroyed()) window.setSize(width, height)
    }, ms + 60)
  }
}

/** Our second start is here, and with it the proof: now or never. */
export function handedOver(window: BrowserWindow) {
  if (wanted !== 'back') return
  bring(window)
  arrived?.()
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
