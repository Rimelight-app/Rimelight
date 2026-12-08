import { readFile, stat, writeFile } from 'node:fs/promises'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import {
  type BackupOpenResult,
  type BackupSaveResult,
  IpcChannels,
} from '../../preload/types'

/** The format's limit (src/service/settings-backup.ts MAX_BYTES). */
const MAX_BYTES = 256 * 1024

/** "Rimelight settings 2026-12-07.json" (local date). */
function suggestedName() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `Rimelight settings ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`
}

/**
 * The automated tests (RIMELIGHT_E2E=1 only) give the file's path in
 * RIMELIGHT_BACKUP_PATH instead of answering a dialog. Never in normal use.
 */
function testPath(): string | null {
  if (process.env.RIMELIGHT_E2E !== '1') return null
  return process.env.RIMELIGHT_BACKUP_PATH || null
}

/**
 * Settings backup (0.6.7): two channels, no general file access. Save: the
 * renderer hands over the JSON text; main asks where to keep it and writes
 * it. Open: main asks which file, refuses one over 256 KB, reads it as UTF-8
 * and returns the text. A path never comes from the renderer.
 */
export function initSettingsBackupIpc() {
  ipcMain.removeHandler(IpcChannels.SettingsBackupSave)
  ipcMain.handle(
    IpcChannels.SettingsBackupSave,
    async (event, text: unknown): Promise<BackupSaveResult> => {
      if (typeof text !== 'string') return 'error'
      if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) return 'error'
      try {
        const parsed = JSON.parse(text)
        if (parsed?.format !== 'rimelight-settings') return 'error'
      } catch {
        return 'error'
      }
      let file = testPath()
      if (!file) {
        const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
        const res = await dialog.showSaveDialog(win as BrowserWindow, {
          defaultPath: `${app.getPath('documents')}/${suggestedName()}`,
          filters: [{ name: 'Rimelight settings', extensions: ['json'] }],
          properties: ['showOverwriteConfirmation', 'createDirectory'],
        })
        if (res.canceled || !res.filePath) return 'cancelled'
        file = res.filePath
      }
      try {
        await writeFile(file, text, 'utf8')
        return 'saved'
      } catch {
        return 'error'
      }
    },
  )

  ipcMain.removeHandler(IpcChannels.SettingsBackupOpen)
  ipcMain.handle(
    IpcChannels.SettingsBackupOpen,
    async (event): Promise<BackupOpenResult> => {
      let file = testPath()
      if (!file) {
        const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
        const res = await dialog.showOpenDialog(win as BrowserWindow, {
          defaultPath: app.getPath('documents'),
          filters: [
            { name: 'Rimelight settings', extensions: ['json'] },
            { name: 'All files', extensions: ['*'] },
          ],
          properties: ['openFile'],
        })
        if (res.canceled || !res.filePaths[0]) return { status: 'cancelled' }
        file = res.filePaths[0]
      }
      try {
        const info = await stat(file)
        if (!info.isFile()) return { status: 'error' }
        if (info.size > MAX_BYTES) return { status: 'too-big' }
        const bytes = await readFile(file)
        if (bytes.length > MAX_BYTES) return { status: 'too-big' }
        let text: string
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        } catch {
          return { status: 'not-text' }
        }
        return { status: 'ok', text }
      } catch {
        return { status: 'error' }
      }
    },
  )
}
