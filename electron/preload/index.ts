import { contextBridge, ipcRenderer } from 'electron'
import { giveBack } from '../main/core/library/bytes'
import type { MiniCommand } from './mini-types'
import {
  IpcChannels,
  IRimelightAPI,
  MpvEventPayload,
  PlayerStateListenerActions,
  SaveQueueReason,
} from './types'

// Custom APIs for renderer
const api: IRimelightAPI = {
  mini: {
    toggle: () => ipcRenderer.send(IpcChannels.MiniToggle),
    onWanted: (func) => {
      ipcRenderer.on(IpcChannels.MiniWanted, (_, wanted: boolean) =>
        func(wanted),
      )
    },
    state: (state, pictures) =>
      ipcRenderer.send(IpcChannels.MiniState, state, pictures),
    onCommand: (func) => {
      ipcRenderer.on(IpcChannels.MiniCommand, (_, command: MiniCommand) =>
        func(command),
      )
    },
    abilities: () => ipcRenderer.invoke(IpcChannels.MiniAbilities),
    reset: () => ipcRenderer.send(IpcChannels.MiniReset),
  },
  enterFullScreen: () => ipcRenderer.send(IpcChannels.ToggleFullscreen, true),
  exitFullScreen: () => ipcRenderer.send(IpcChannels.ToggleFullscreen, false),
  isFullScreen: () => ipcRenderer.invoke(IpcChannels.IsFullScreen),
  fullscreenStatusListener: (func) => {
    ipcRenderer.on(IpcChannels.FullscreenStatus, (_, status: boolean) =>
      func(status),
    )
  },
  removeFullscreenStatusListener: () => {
    ipcRenderer.removeAllListeners(IpcChannels.FullscreenStatus)
  },
  isMaximized: () => ipcRenderer.invoke(IpcChannels.IsMaximized),
  maximizedStatusListener: (func) => {
    ipcRenderer.on(IpcChannels.MaximizedStatus, (_, status: boolean) =>
      func(status),
    )
  },
  removeMaximizedStatusListener: () => {
    ipcRenderer.removeAllListeners(IpcChannels.MaximizedStatus)
  },
  toggleMaximize: (isMaximized) =>
    ipcRenderer.send(IpcChannels.ToggleMaximize, isMaximized),
  toggleMinimize: () => ipcRenderer.send(IpcChannels.ToggleMinimize),
  closeWindow: () => ipcRenderer.send(IpcChannels.CloseWindow),
  setTitleBarOverlayColors: (color) =>
    ipcRenderer.send(IpcChannels.ThemeChanged, color),
  setNativeTheme: (isDark) =>
    ipcRenderer.send(IpcChannels.UpdateNativeTheme, isDark),
  downloadFile: (payload) =>
    ipcRenderer.send(IpcChannels.HandleDownloads, payload),
  onDownloadEnded: (func) => {
    ipcRenderer.on(IpcChannels.DownloadCompleted, (_, fileId: string) =>
      func(fileId, true),
    )
    ipcRenderer.on(IpcChannels.DownloadFailed, (_, fileId: string) =>
      func(fileId, false),
    )
  },
  setTaskbarProgress: (progress, mode) => {
    ipcRenderer.send(IpcChannels.SetTaskbarProgress, progress, mode)
  },
  setKeepAwake: (on) => {
    ipcRenderer.send(IpcChannels.SetKeepAwake, on)
  },
  updatePlayerState: (payload) => {
    ipcRenderer.send(IpcChannels.UpdatePlayerState, payload)
  },
  playerStateListener: (func) => {
    ipcRenderer.on(
      IpcChannels.PlayerStateListener,
      (_, state: PlayerStateListenerActions) => func(state),
    )
  },
  onFinishPlayback: (func) => {
    ipcRenderer.removeAllListeners(IpcChannels.FinishPlayback)
    ipcRenderer.on(IpcChannels.FinishPlayback, () => {
      func()
        .catch(() => {})
        .finally(() => ipcRenderer.send(IpcChannels.PlaybackFinished))
    })
  },
  onSaveQueueNow: (func) => {
    ipcRenderer.removeAllListeners(IpcChannels.SaveQueueNow)
    ipcRenderer.on(IpcChannels.SaveQueueNow, (_, reason: SaveQueueReason) =>
      func(reason),
    )
  },
  saveAppSettings: (payload) => {
    ipcRenderer.send(IpcChannels.SaveAppSettings, payload)
  },
  checkForUpdates: () => ipcRenderer.invoke(IpcChannels.CheckForUpdates),
  downloadUpdate: () => ipcRenderer.send(IpcChannels.DownloadUpdate),
  quitAndInstall: () => ipcRenderer.send(IpcChannels.QuitAndInstall),
  onUpdateAvailable: (callback) => {
    ipcRenderer.on(IpcChannels.UpdateAvailable, (_, info) => callback(info))
  },
  onUpdateNotAvailable: (callback) => {
    ipcRenderer.on(IpcChannels.UpdateNotAvailable, () => callback())
  },
  onUpdateError: (callback) => {
    ipcRenderer.on(IpcChannels.UpdateError, (_, error) => callback(error))
  },
  onDownloadProgress: (callback) => {
    ipcRenderer.on(IpcChannels.DownloadProgress, (_, progress) =>
      callback(progress),
    )
  },
  onUpdateDownloaded: (callback) => {
    ipcRenderer.on(IpcChannels.UpdateDownloaded, (_, info) => callback(info))
  },
  appVersions: () => ipcRenderer.invoke(IpcChannels.AppVersions),
  progress: {
    save: (json) => ipcRenderer.send(IpcChannels.ProgressSave, json),
    load: () => ipcRenderer.sendSync(IpcChannels.ProgressLoad),
  },
  perf: {
    systemInfo: () => ipcRenderer.invoke(IpcChannels.PerfSystemInfo),
    recordTrace: () => ipcRenderer.invoke(IpcChannels.PerfRecordTrace),
    showTrace: (file) => ipcRenderer.invoke(IpcChannels.PerfShowTrace, file),
  },
  settingsBackup: {
    save: (text) => ipcRenderer.invoke(IpcChannels.SettingsBackupSave, text),
    open: () => ipcRenderer.invoke(IpcChannels.SettingsBackupOpen),
  },
  signIns: {
    load: () => ipcRenderer.sendSync(IpcChannels.SignInsLoad),
    save: (tokens) => ipcRenderer.invoke(IpcChannels.SignInsSave, tokens),
    onOpened: (func) => {
      ipcRenderer.on(IpcChannels.SignInsOpened, () => func())
    },
  },
  localLibrary: {
    state: () => ipcRenderer.invoke(IpcChannels.LocalLibraryState),
    addFolder: () => ipcRenderer.invoke(IpcChannels.LocalLibraryAddFolder),
    addPath: (folder) =>
      ipcRenderer.invoke(IpcChannels.LocalLibraryAddPath, folder),
    removeFolder: (folder) =>
      ipcRenderer.invoke(IpcChannels.LocalLibraryRemoveFolder, folder),
    rescan: () => ipcRenderer.invoke(IpcChannels.LocalLibraryRescan),
    connect: () => ipcRenderer.invoke(IpcChannels.LocalLibraryConnect),
  },
  library: {
    open: (account, proof) =>
      ipcRenderer.invoke(IpcChannels.LibraryOpen, account, proof),
    read: (lib, op, args) =>
      ipcRenderer.invoke(IpcChannels.LibraryRead, lib, op, args),
    write: (lib, op, args) => {
      const answer = ipcRenderer.invoke(IpcChannels.LibraryWrite, lib, op, args)
      // The bridge's own copy: it is on its way.
      giveBack(args)
      return answer
    },
    keep: (accounts) => ipcRenderer.invoke(IpcChannels.LibraryKeep, accounts),
  },
  mpv: {
    status: () => ipcRenderer.invoke(IpcChannels.MpvStatus),
    probe: () => ipcRenderer.invoke(IpcChannels.MpvProbe),
    setEngine: (engine) => ipcRenderer.invoke(IpcChannels.MpvSetEngine, engine),
    relaunch: () => ipcRenderer.send(IpcChannels.MpvRelaunch),
    devices: () => ipcRenderer.invoke(IpcChannels.MpvDevices),
    caps: (key, force) => ipcRenderer.invoke(IpcChannels.MpvCaps, key, force),
    load: (request) => ipcRenderer.invoke(IpcChannels.MpvLoad, request),
    setServerUrl: (url) => ipcRenderer.send(IpcChannels.MpvSetServerUrl, url),
    setPause: (paused) => ipcRenderer.invoke(IpcChannels.MpvSetPause, paused),
    seek: (seconds) => ipcRenderer.invoke(IpcChannels.MpvSeek, seconds),
    stop: () => ipcRenderer.invoke(IpcChannels.MpvStop),
    setSoftVolume: (volume) =>
      ipcRenderer.invoke(IpcChannels.MpvSetSoftVolume, volume),
    setHwVolume: (key, percent) =>
      ipcRenderer.invoke(IpcChannels.MpvSetHwVolume, key, percent),
    setLoop: (loop) => ipcRenderer.invoke(IpcChannels.MpvSetLoop, loop),
    setSpeed: (speed) => ipcRenderer.invoke(IpcChannels.MpvSetSpeed, speed),
    setNext: (next) => ipcRenderer.invoke(IpcChannels.MpvSetNext, next),
    onEvent: (func) => {
      const listener = (_: unknown, event: MpvEventPayload) => func(event)
      ipcRenderer.on(IpcChannels.MpvEvent, listener)
      return () => {
        ipcRenderer.removeListener(IpcChannels.MpvEvent, listener)
      }
    },
  },
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('envVars', {
      XDG_CURRENT_DESKTOP: process.env.XDG_CURRENT_DESKTOP,
    })
  } catch (error) {
    console.error(error)
  }
} else {
  // Without context isolation. Object.assign type-checks in both projects
  // that include this file (only the web one declares these on Window).
  Object.assign(window, {
    api,
    envVars: { XDG_CURRENT_DESKTOP: process.env.XDG_CURRENT_DESKTOP },
  })
}
