import { open, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { app, contentTracing, ipcMain, screen, shell } from 'electron'
import { IpcChannels, type PerfSystemInfo } from '../../preload/types'
import { mainWindow } from '../window'

/**
 * Settings → About → Performance info (0.7.1): read-only facts about how this
 * computer draws Rimelight, and a 10-second Perfetto trace. Nothing here
 * changes how the app draws, and nothing is saved in the settings.
 */

/** How long a trace records. */
export const TRACE_MS = 10_000

/** Chromium's own categories for frames, scripts, style, layout and paint. */
const TRACE_CATEGORIES = [
  'toplevel',
  'benchmark',
  'blink',
  'cc',
  'gpu',
  'viz',
  'input',
  'latencyInfo',
  'v8.execute',
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'disabled-by-default-devtools.timeline.stack',
  'disabled-by-default-devtools.timeline.invalidationTracking',
  'disabled-by-default-cc.debug.scheduler.frames',
  'disabled-by-default-viz.surface_id_flow',
  'disabled-by-default-v8.cpu_profiler',
]

/**
 * Wayland or X11 (Linux). Electron 45 picks the platform itself
 * (--ozone-platform-hint=auto): native Wayland in a Wayland session unless
 * --ozone-platform / ELECTRON_OZONE_PLATFORM_HINT says otherwise.
 */
function displayServer(): PerfSystemInfo['displayServer'] {
  if (process.platform !== 'linux') return null
  const cl = app.commandLine
  const forced =
    cl.getSwitchValue('ozone-platform') ||
    (cl.getSwitchValue('ozone-platform-hint') !== 'auto'
      ? cl.getSwitchValue('ozone-platform-hint')
      : '') ||
    process.env.ELECTRON_OZONE_PLATFORM_HINT ||
    ''
  if (forced === 'x11') return 'x11'
  if (forced === 'wayland')
    return process.env.WAYLAND_DISPLAY ? 'wayland' : 'x11'
  const session = (process.env.XDG_SESSION_TYPE ?? '').toLowerCase()
  if (session === 'wayland' && process.env.WAYLAND_DISPLAY) return 'wayland'
  return 'x11'
}

export function perfSystemInfo(): PerfSystemInfo {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  const display = win
    ? screen.getDisplayMatching(win.getBounds())
    : screen.getPrimaryDisplay()
  const status = app.getGPUFeatureStatus()
  return {
    displayHz: Math.round(display.displayFrequency || 0),
    scaleFactor: display.scaleFactor,
    gpuCompositing: String(status.gpu_compositing ?? 'unknown'),
    displayServer: displayServer(),
    platform:
      process.platform === 'linux' ||
      process.platform === 'win32' ||
      process.platform === 'darwin'
        ? process.platform
        : 'other',
  }
}

let recording: Promise<string> | null = null

/**
 * Chromium writes the trace either as JSON or in Perfetto's own binary
 * format (Electron 45: binary). ui.perfetto.dev opens both; the name says
 * which it is.
 */
async function nameByFormat(file: string) {
  const fh = await open(file, 'r')
  const { buffer } = await fh.read(Buffer.alloc(1), 0, 1, 0)
  await fh.close()
  const json = buffer[0] === 0x7b || buffer[0] === 0x5b // { or [
  const named = file.replace(/\.tmp$/, json ? '.json' : '.perfetto-trace')
  await rename(file, named)
  return named
}

function traceFileName() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `rimelight-trace-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.tmp`
}

/**
 * Records TRACE_MS of Chromium's trace and saves it to the Downloads folder
 * (ui.perfetto.dev opens it). Resolves with the path.
 * A second press while one records gets the same recording.
 */
export function recordTrace(ms = TRACE_MS): Promise<string> {
  if (recording) return recording
  recording = (async () => {
    try {
      await contentTracing.startRecording({
        included_categories: TRACE_CATEGORIES,
        excluded_categories: ['*'],
        trace_buffer_size_in_kb: 256 * 1024,
      })
      await new Promise((r) => setTimeout(r, ms))
      const file = join(app.getPath('downloads'), traceFileName())
      return await nameByFormat(await contentTracing.stopRecording(file))
    } finally {
      recording = null
    }
  })()
  return recording
}

export function initPerfIpc() {
  ipcMain.removeHandler(IpcChannels.PerfSystemInfo)
  ipcMain.handle(IpcChannels.PerfSystemInfo, () => perfSystemInfo())
  // Only a file this session's trace button saved can be shown.
  const saved = new Set<string>()
  ipcMain.removeHandler(IpcChannels.PerfRecordTrace)
  ipcMain.handle(IpcChannels.PerfRecordTrace, async () => {
    const file = await recordTrace()
    saved.add(file)
    return file
  })
  ipcMain.removeHandler(IpcChannels.PerfShowTrace)
  ipcMain.handle(IpcChannels.PerfShowTrace, (_, file: unknown) => {
    if (typeof file === 'string' && saved.has(file))
      shell.showItemInFolder(file)
  })
}

/**
 * RIMELIGHT_TRACE=1: record a trace from start-up (10 s from when the window
 * has loaded) and print where it was saved.
 */
export function traceAtStartIfAsked() {
  if (process.env.RIMELIGHT_TRACE !== '1') return
  // Starts before the window exists, so the first frames are in it too.
  contentTracing
    .startRecording({
      included_categories: TRACE_CATEGORIES,
      excluded_categories: ['*'],
      trace_buffer_size_in_kb: 256 * 1024,
    })
    .then(() => {
      const stop = () => {
        setTimeout(() => {
          const file = join(app.getPath('downloads'), traceFileName())
          contentTracing
            .stopRecording(file)
            .then(nameByFormat)
            .then((f) => console.log(`[Rimelight] start-up trace saved: ${f}`))
            .catch((e) => console.error('[Rimelight] trace failed', e))
        }, TRACE_MS)
      }
      const w = mainWindow
      if (w && !w.isDestroyed()) w.webContents.once('did-finish-load', stop)
      else
        app.once('browser-window-created', (_, bw) =>
          bw.webContents.once('did-finish-load', stop),
        )
    })
    .catch((e) => console.error('[Rimelight] trace failed', e))
}
