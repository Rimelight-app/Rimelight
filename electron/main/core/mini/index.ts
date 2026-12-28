import { type ChildProcess, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { platform } from '@electron-toolkit/utils'
import { app, type BrowserWindow, ipcMain, screen } from 'electron'
import type {
  MiniAbilities,
  MiniCommand,
  MiniPictureSources,
  MiniSettings,
  MiniState,
  MiniToPage,
} from '../../../preload/mini-types'
import { IpcChannels } from '../../../preload/types'
import {
  hyprland,
  MINI_TITLE,
  onWayland,
  ownSwitches,
  putAway,
  showAgain,
} from '../desktop'
import { drawScale } from '../desktop/x11'
import { RimelightStore } from '../store'
import type { FromHelper, ToHelper } from './helper'
import { createPictures } from './pictures'
import {
  corner,
  FIRST,
  openAt,
  type Rect,
  readCommand,
  settingsOf,
  sizeOf,
} from './rules'
import { abilitiesOf, type MiniKind, openMiniWindow } from './window'

/**
 * The mini player (0.8.1): opens and closes the small window, passes the main
 * window's state on to it and its commands back. The main window owns the
 * sound and the queue; with the mini player closed none of this does anything.
 */

type Place = Partial<Rect>
const place = new RimelightStore<{ place: Place }>({
  name: 'mini-window',
  defaults: { place: {} },
})

/** One small window, wherever it lives. */
type Shown = {
  kind: MiniKind
  send: (message: MiniToPage) => void
  apply: (settings: MiniSettings) => void
  reset: () => void
  /** Its size and place are saved, then it goes. */
  close: () => Promise<void>
}

const HELPER_MS = 3000
/** A helper that ran this long and then ended wasn't broken from the start. */
const STEADY_MS = 60_000
const PICTURE_PX = 400
/** The main window answers at once; one that hangs isn't waited for. */
const STATE_MS = 1500

let main: BrowserWindow | null = null
let mini: Shown | null = null
/** Counts openings: what still arrives from an earlier one is ignored. */
let turn = 0
let opening = false
let state: MiniState | null = null
let stateArrived = () => {}
let sources: MiniPictureSources = {}
let pictures: ReturnType<typeof createPictures> | null = null
let size = FIRST
/** The helper didn't run the last time: a normal window took its place. */
let helperFailed = false
let saidSo = false

const kindHere = (): MiniKind => {
  if (platform.isWindows) return 'windows'
  if (hyprland) return 'hyprland'
  return onWayland ? 'helper' : 'x11'
}
const abilities = (): MiniAbilities =>
  abilitiesOf(mini?.kind ?? (helperFailed ? 'plain' : kindHere()))

const toMain = (channel: IpcChannels, value: unknown) => {
  if (main && !main.isDestroyed()) main.webContents.send(channel, value)
}
const wanted = () => mini !== null || opening

const savePlace = (r: Place) => {
  const s = sizeOf(r)
  if (!s) return
  size = s
  try {
    place.set('place', { x: r.x, y: r.y, ...s })
  } catch {
    // Only its place is lost.
  }
  wantPictures()
}

function wantPictures() {
  if (!state || !pictures) return
  // The cover can be as large as the window's shorter side and a bit more.
  const px =
    Math.min(size.width, size.height) *
    1.25 *
    Math.max(1, ...screen.getAllDisplays().map((d) => d.scaleFactor))
  pictures.want(
    sources,
    state.song?.cover ?? null,
    settingsOf(state).nextSongs ? state.next.map((s) => s.cover) : [],
    px > PICTURE_PX,
  )
}

function command(c: MiniCommand, token?: string) {
  if (c.do === 'back') closeMini({ back: true, token })
  else toMain(IpcChannels.MiniCommand, c)
}

// ------------------------------------------------------------------- opening

export async function openMini() {
  if (wanted() || !main || main.isDestroyed()) return
  const mine = ++turn
  opening = true
  const window = main
  pictures = createPictures(window.webContents.session, (picture) => {
    if (mine === turn) mini?.send({ picture })
  })
  // The settings come with the state, and they decide how it opens.
  const arrived = new Promise<void>((resolve) => {
    stateArrived = resolve
    setTimeout(resolve, STATE_MS)
  })
  toMain(IpcChannels.MiniWanted, true)
  try {
    await arrived
    const next = mine === turn ? await open(mine, window) : null
    if (mine !== turn) {
      await next?.close()
      return
    }
    mini = next
  } finally {
    if (mine === turn) opening = false
  }
  if (!mini) {
    closeMini({ back: true })
    return
  }
  if (state) mini.send({ state })
  wantPictures()
  // Also those that came while there was nobody to have them.
  pictures?.all()
}

async function open(
  mine: number,
  window: BrowserWindow,
): Promise<Shown | null> {
  const kind = kindHere()
  if (kind !== 'helper') return openHere(kind, mine, window)
  for (let tries = 0; tries < 2; tries++) {
    const helper = await openHelper(mine, window)
    if (helper || mine !== turn) {
      helperFailed = false
      return helper
    }
  }
  helperFailed = true
  return openHere('plain', mine, window)
}

/** The main window gives way, once the small one is there. */
const shown = (mine: number) => {
  if (mine !== turn || !main || main.isDestroyed()) return
  if (settingsOf(state).minimizeMain) putAway(main)
  if (helperFailed && !saidSo) {
    saidSo = true
    mini?.send({ notice: 'notOnTop' })
  }
}

/** It ended without being asked to. */
const gone = (mine: number) => {
  if (mine !== turn) return
  closeMini({ back: true })
}

async function openHere(
  kind: MiniKind,
  mine: number,
  window: BrowserWindow,
): Promise<Shown | null> {
  const saved = place.get('place')
  const settings = settingsOf(state)
  let bounds: Rect
  let corners: number | undefined
  if (kind === 'hyprland' && hyprland) {
    const area = await hyprland.area()
    if (mine !== turn) return null
    const free = area ?? { ...screen.getPrimaryDisplay().workArea, x: 0, y: 0 }
    bounds = openAt(saved, [free])
    corners = (await hyprland.rounding()) ?? undefined
    // Right before it opens: a theme change of Omarchy's reads Hyprland's
    // files again and forgets it.
    await hyprland.rule(MINI_TITLE, bounds, onTopThere(settings))
    if (mine !== turn) return null
  } else {
    const here = screen.getDisplayMatching(window.getBounds())
    const rest = screen.getAllDisplays().filter((d) => d.id !== here.id)
    bounds = openAt(
      saved,
      [here, ...rest].map((d) => d.workArea),
    )
  }
  let applied = settings
  let resizing = false
  let next: { width: number; height: number } | null = null
  /** Hyprland's own idea of our window. */
  const there = async () =>
    (await hyprland?.windows(process.pid))?.find((w) => w.title === MINI_TITLE)
  const w = openMiniWindow({
    kind,
    bounds,
    settings,
    corners,
    told: {
      command,
      shown: () => shown(mine),
      // On Hyprland a window doesn't know its place; see close().
      bounds: (r) => {
        if (kind !== 'hyprland') savePlace(r)
        else savePlace({ ...place.get('place'), ...sizeOf(r) })
      },
      resize: async (to) => {
        next = to
        if (resizing) return
        resizing = true
        const own = await there()
        while (next && own) {
          const { width, height } = next
          next = null
          const [x, y] = own.at
          await hyprland?.setBounds(own, { x, y, width, height })
        }
        resizing = false
      },
      closed: () => gone(mine),
    },
  })
  w.win.webContents.on('did-finish-load', () => {
    if (state) w.send({ state })
    pictures?.all()
  })
  w.win.webContents.on('render-process-gone', () => w.win.reload())
  return {
    kind,
    send: w.send,
    apply: async (settings) => {
      const before = applied
      applied = settings
      w.apply(settings)
      if (kind !== 'hyprland' || onTopThere(before) === onTopThere(settings))
        return
      const own = await there()
      if (own) await hyprland?.pin(own, onTopThere(settings))
    },
    reset: async () => {
      if (kind !== 'hyprland') {
        const here = screen.getDisplayMatching(w.win.getBounds()).workArea
        w.place(corner(here, FIRST))
        return
      }
      const own = await there()
      const area = await hyprland?.area()
      if (own && area) await hyprland?.place(own, corner(area, FIRST))
    },
    close: async () => {
      if (kind === 'hyprland') {
        const own = await there()
        if (own) savePlace(await onScreen(own))
      }
      w.close()
    },
  }
}

/** Hyprland's pin is both: above everything and on every workspace. */
const onTopThere = (s: MiniSettings) => s.keepOnTop && s.allWorkspaces

const onScreen = async (w: {
  at: [number, number]
  size: [number, number]
}): Promise<Rect> => {
  const origin = (await hyprland?.origin(w.at)) ?? [0, 0]
  return {
    x: w.at[0] - origin[0],
    y: w.at[1] - origin[1],
    width: w.size[0],
    height: w.size[1],
  }
}

// ---------------------------------------------------------------- the helper

/** The width of all screens in the desktop's units, for drawScale. */
const desktopWidth = () => {
  const b = screen.getAllDisplays().map((d) => d.bounds)
  return (
    Math.max(...b.map((r) => r.x + r.width)) - Math.min(...b.map((r) => r.x))
  )
}

async function startHelper(scale: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-mini-'))
  const child = spawn(
    process.execPath,
    [
      ...(app.isPackaged ? [] : [app.getAppPath()]),
      ...ownSwitches().filter((s) => !s.startsWith('--user-data-dir')),
      '--mini-helper',
      '--ozone-platform=x11',
      `--force-device-scale-factor=${scale}`,
      `--user-data-dir=${dir}`,
      // It gets all it shows from the app and needs no network. Without this
      // Chromium fetches a spelling dictionary from Google at every start,
      // because the folder is always new.
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
      // So the network needs no program of its own either (15 MB).
      '--enable-features=NetworkServiceInProcess2',
      // The checks read what it shows (tools/dev-rig/gnome).
      ...(process.env.RIMELIGHT_E2E === '1'
        ? ['--remote-debugging-port=0']
        : []),
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: process.env },
  )
  child.once('exit', () => {
    // Its other processes may still write for a moment.
    for (const ms of [0, 500, 3000])
      setTimeout(
        () => fs.rm(dir, { recursive: true, force: true }, () => {}),
        ms,
      ).unref()
  })
  const ready = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), HELPER_MS)
    const end = (good: boolean) => {
      clearTimeout(timer)
      resolve(good)
    }
    child.once('message', () => end(true))
    child.once('error', () => end(false))
    child.once('exit', () => end(false))
  })
  if (ready) return child
  child.kill('SIGKILL')
  return null
}

async function openHelper(
  mine: number,
  window: BrowserWindow,
): Promise<Shown | null> {
  let scale = await drawScale(desktopWidth()).catch(() => null)
  // Without an X server (XWayland can be missing) it can't run at all.
  if (scale === null || mine !== turn) return null
  let child = await startHelper(scale)
  if (!child || mine !== turn) {
    child?.kill()
    return null
  }
  let asked = false
  let restarted = 0
  const say = (message: ToHelper) => {
    if (child?.connected) child.send(message)
  }
  const last: { state?: MiniState } = {}

  function listen(c: ChildProcess) {
    const since = Date.now()
    c.on('message', (message: FromHelper) => {
      if (mine !== turn && !('bounds' in message)) return
      if ('command' in message) {
        const asks = readCommand(message.command)
        const { token } = message
        if (asks) command(asks, typeof token === 'string' ? token : undefined)
      } else if ('bounds' in message) savePlace(message.bounds)
      else if ('shown' in message) shown(mine)
      else if ('closed' in message && !asked) {
        asked = true
        gone(mine)
      }
    })
    c.on('exit', async () => {
      if (c !== child || asked || mine !== turn) return
      if (Date.now() - since > STEADY_MS) restarted = 0
      if (restarted++ === 0) again()
      else instead()
    })
    say({ open: { saved: place.get('place'), settings: settingsOf(state) } })
  }

  /** A new one in its place: also when the scale or the screens change, for
   * an X11 window that lives through that doubles its size. One at a time. */
  let starting = false
  let onceMore = false
  async function again() {
    onceMore = starting
    if (starting) return
    starting = true
    const fresh = await startHelper(scale ?? 1)
    starting = false
    if (mine !== turn || asked) {
      fresh?.kill('SIGKILL')
      return
    }
    const old = child
    child = fresh
    old?.kill('SIGKILL')
    if (!fresh) {
      instead()
      return
    }
    listen(fresh)
    if (last.state) say({ page: { state: last.state } })
    pictures?.all()
    if (onceMore) again()
  }

  /** It doesn't run here: a normal window, that says so. */
  async function instead() {
    end()
    helperFailed = true
    const next = await openHere('plain', mine, window)
    if (mine !== turn) {
      next?.close()
      return
    }
    mini = next
    if (last.state) next?.send({ state: last.state })
    pictures?.all()
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const changed = () => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const now = await drawScale(desktopWidth()).catch(() => scale)
      if (mine !== turn || asked) return
      scale = now
      await again()
    }, 700)
  }
  const end = () => {
    asked = true
    clearTimeout(timer)
    screen.off('display-metrics-changed', changed)
    screen.off('display-added', changed)
    screen.off('display-removed', changed)
  }
  screen.on('display-metrics-changed', changed)
  screen.on('display-added', changed)
  screen.on('display-removed', changed)

  listen(child)
  return {
    kind: 'helper',
    send: (message) => {
      if ('state' in message) last.state = message.state
      say({ page: message })
    },
    apply: (settings) => say({ apply: settings }),
    reset: () => say({ reset: true }),
    close: async () => {
      end()
      const c = child
      if (!c || c.exitCode !== null || c.signalCode !== null) return
      say({ close: true })
      await new Promise<void>((resolve) => {
        const force = setTimeout(() => {
          c.kill('SIGKILL')
          resolve()
        }, 1000)
        c.once('exit', () => {
          clearTimeout(force)
          resolve()
        })
      })
    },
  }
}

// ------------------------------------------------------------------- closing

/** `back`: the main window comes back to the screen. */
export async function closeMini({
  back = false,
  token,
}: {
  back?: boolean
  token?: string
} = {}) {
  const was = mini
  const open = wanted()
  mini = null
  opening = false
  turn++
  pictures?.end()
  pictures = null
  if (open) toMain(IpcChannels.MiniWanted, false)
  // The main window first: nobody waits for the small one to go.
  const coming =
    back && main && !main.isDestroyed() ? showAgain(main, token) : null
  state = null
  // Except the normal window on GNOME: its keyboard is the proof that lets
  // the main window come back, so it goes after that.
  if (was?.kind === 'plain' && coming)
    await Promise.race([coming, new Promise((r) => setTimeout(r, 1000))])
  await was?.close()
}

export function setupMiniIpc(window: BrowserWindow) {
  main = window
  window.on('closed', () => {
    if (main !== window) return
    main = null
    closeMini()
  })

  // A page that has (re)loaded asks whether somebody waits for its state.
  ipcMain.removeHandler(IpcChannels.MiniAbilities)
  ipcMain.handle(IpcChannels.MiniAbilities, () => abilities())
  for (const channel of [
    IpcChannels.MiniToggle,
    IpcChannels.MiniState,
    IpcChannels.MiniReset,
  ])
    ipcMain.removeAllListeners(channel)
  const from = (event: Electron.IpcMainEvent) =>
    !window.isDestroyed() && event.sender === window.webContents

  ipcMain.on(IpcChannels.MiniToggle, (event) => {
    if (!from(event)) return
    if (wanted()) closeMini({ back: true })
    else openMini()
  })
  ipcMain.on(
    IpcChannels.MiniState,
    (event, next: MiniState, from_: MiniPictureSources) => {
      if (!from(event) || !wanted()) return
      const before = settingsOf(state)
      state = next
      sources = from_
      stateArrived()
      mini?.send({ state })
      const now = settingsOf(state)
      if (JSON.stringify(now) !== JSON.stringify(before)) mini?.apply(now)
      wantPictures()
    },
  )
  ipcMain.on(IpcChannels.MiniReset, (event) => {
    if (!from(event)) return
    size = FIRST
    place.set('place', {})
    mini?.reset()
  })
  window.webContents.on('did-finish-load', () => {
    if (wanted()) toMain(IpcChannels.MiniWanted, true)
  })
}
