import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { platform } from '@electron-toolkit/utils'
import { app, ipcMain, safeStorage } from 'electron'
import { IpcChannels, type SignInsLoaded } from '../../preload/types'
import { mainWindow } from '../window'
import { createSignInsBox, protectedOnLinux } from './sign-ins-box'

/**
 * Sign-ins in the system's safe storage (0.8.0); until 0.7.5 they stood in the
 * window's own storage, readable for every program. How they get here, and
 * what happens without such a storage: src/store/sign-ins.ts.
 *
 * The page needs them before its first request, so it waits for the answer.
 * The file is opened as soon as the app is ready, next to making the window:
 * usually it is open long before the page asks. A locked keyring asks for its
 * password; then the app opens without it after a moment and takes the
 * sign-ins when they come.
 */
const PATIENCE_MS = 5_000

export function initSignInsIpc() {
  const file = join(app.getPath('userData'), 'store', 'sign-ins.json')
  const box = createSignInsBox({
    file,
    encrypt: (text) => safeStorage.encryptStringAsync(text),
    decrypt: async (data) =>
      (await safeStorage.decryptStringAsync(data)).result,
    isProtected: platform.isLinux ? protectedOnLinux : () => true,
  })
  let loading: Promise<SignInsLoaded> | null = null

  // Only with a file: who has none is never asked for a password at the start.
  app.whenReady().then(() => {
    if (box.exists()) loading = box.load()
  })

  ipcMain.removeAllListeners(IpcChannels.SignInsLoad)
  ipcMain.on(IpcChannels.SignInsLoad, (event) => {
    const answer = loading ?? box.load()
    // A page that is loaded again gets what is right by then.
    loading = null
    let late = false
    const patience = setTimeout(() => {
      late = true
      event.returnValue = { tokens: {}, stored: {}, closed: true }
    }, PATIENCE_MS)
    answer.then((loaded) => {
      clearTimeout(patience)
      if (!late) {
        event.returnValue = loaded
        return
      }
      if (Object.keys(loaded.tokens).length && !mainWindow?.isDestroyed())
        mainWindow?.webContents.send(IpcChannels.SignInsOpened)
    })
  })

  ipcMain.removeHandler(IpcChannels.SignInsSave)
  ipcMain.handle(IpcChannels.SignInsSave, (_, tokens: unknown) => {
    mkdirSync(dirname(file), { recursive: true })
    return box.save(tokens as Parameters<typeof box.save>[0])
  })
}
