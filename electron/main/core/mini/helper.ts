import fs from 'node:fs'
import { app, screen } from 'electron'
import type { MiniSettings, MiniToPage } from '../../../preload/mini-types'
import { corner, FIRST, openAt, type Rect } from './rules'
import { type MiniWindow, openMiniWindow } from './window'

/**
 * The mini player in a program of its own (0.8.1): GNOME and KDE only keep
 * X11 windows on top, so Rimelight starts itself a second time as an X11
 * program with nothing but this window. It gets everything from the app and
 * ends with it.
 */
export type ToHelper =
  | { open: { saved: unknown; settings: MiniSettings } }
  | { page: MiniToPage }
  | { apply: MiniSettings }
  /** Back to its first size and place. */
  | { reset: true }
  | { close: true }

export type FromHelper =
  | { ready: true }
  | { shown: true }
  | { bounds: Rect }
  | { command: unknown; token?: string }
  | { closed: true }

const say = (message: FromHelper) => {
  if (process.connected) process.send?.(message)
}

/** Its data folder is only for this run. */
function leave() {
  try {
    fs.rmSync(app.getPath('userData'), {
      recursive: true,
      force: true,
      maxRetries: 3,
    })
  } catch {
    // The app clears it away, too.
  }
  // Not app.exit(): Chromium would write its files once more.
  process.kill(process.pid, 'SIGKILL')
}

/** Closed by hand (Alt+F4), or because the app asked for it. */
const closed = () => {
  if (!process.connected) leave()
  else process.send?.({ closed: true } satisfies FromHelper, leave)
}

/** The free part of every screen; X11 programs don't know the current one. */
const areas = () => {
  const main = screen.getPrimaryDisplay()
  const rest = screen.getAllDisplays().filter((d) => d.id !== main.id)
  return [main, ...rest].map((d) => d.workArea)
}

let mini: MiniWindow | null = null
/** What the page has to know once it is there. */
const waiting: MiniToPage[] = []

process.on('disconnect', leave)
process.on('message', (message: ToHelper) => {
  if ('open' in message && !mini) {
    const { saved, settings } = message.open
    mini = openMiniWindow({
      kind: 'helper',
      bounds: openAt(saved, areas()),
      settings,
      told: {
        command: (command, token) => say({ command, token }),
        shown: () => say({ shown: true }),
        bounds: (bounds) => say({ bounds }),
        resize: () => {},
        closed,
      },
    })
    mini.win.webContents.on('did-finish-load', () => {
      for (const m of waiting) mini?.send(m)
    })
    mini.win.webContents.on('render-process-gone', () => app.exit(1))
  } else if ('page' in message) {
    // The last of each kind; the page may load a second time.
    const kind = Object.keys(message.page)[0]
    const i = waiting.findIndex((m) => kind in m && kind !== 'picture')
    if (i >= 0) waiting.splice(i, 1)
    waiting.push(message.page)
    if (waiting.length > 12)
      waiting.splice(
        waiting.findIndex((m) => 'picture' in m),
        1,
      )
    mini?.send(message.page)
  } else if ('apply' in message) mini?.apply(message.apply)
  else if ('reset' in message) mini?.place(corner(areas()[0], FIRST))
  else if ('close' in message) {
    if (mini) mini.close()
    else leave()
  }
})
app.on('window-all-closed', leave)
app.whenReady().then(() => say({ ready: true }))
