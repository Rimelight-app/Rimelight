import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { IpcChannels } from '../../preload/types'

/**
 * Player progress for resuming after a restart (0.7.1): a tiny JSON file in
 * the app's data folder, written by the main process when the renderer saves
 * (at most every 5 s while playing, and on pause, seek, song change, quit).
 * A file written here survives the app being killed; localStorage only
 * reaches the disk every few seconds.
 */
const MAX_BYTES = 512

function file() {
  return join(app.getPath('userData'), 'player-progress.json')
}

/**
 * Only {progress, accumulated, savedAt} with finite numbers, and since 0.8.0
 * `entry` (which song of the queue it is), is kept.
 */
function valid(text: unknown): text is string {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return false
  try {
    const v = JSON.parse(text)
    return (
      v !== null &&
      typeof v === 'object' &&
      Number.isFinite(v.progress) &&
      Number.isFinite(v.accumulated) &&
      Number.isFinite(v.savedAt) &&
      (v.entry === undefined || typeof v.entry === 'string') &&
      Object.keys(v).every((k) =>
        ['progress', 'accumulated', 'savedAt', 'entry'].includes(k),
      )
    )
  } catch {
    return false
  }
}

export function initProgressFileIpc() {
  // A save older than the last one written is dropped (two windows, or a
  // late message), so an older position never replaces a newer one.
  let newest = 0
  ipcMain.removeAllListeners(IpcChannels.ProgressSave)
  ipcMain.on(IpcChannels.ProgressSave, (_, text: unknown) => {
    if (!valid(text)) return
    const savedAt = JSON.parse(text).savedAt as number
    if (savedAt < newest) return
    newest = savedAt
    try {
      const tmp = `${file()}.tmp`
      writeFileSync(tmp, text)
      renameSync(tmp, file())
    } catch {
      /* the next save tries again */
    }
  })
  ipcMain.removeAllListeners(IpcChannels.ProgressLoad)
  ipcMain.on(IpcChannels.ProgressLoad, (event) => {
    try {
      const text = readFileSync(file(), 'utf8')
      event.returnValue = valid(text) ? text : null
    } catch {
      event.returnValue = null
    }
  })
}
