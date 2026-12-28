import {
  type ProgressInfo,
  type UpdateCheckResult,
  type UpdateDownloadedEvent,
  type UpdateInfo,
} from 'electron-updater'
import { IDownloadPayload } from '../main/core/downloads'
import { ISettingPayload } from '../main/core/settings'
import type {
  MiniAbilities,
  MiniCommand,
  MiniPictureSources,
  MiniState,
} from './mini-types'

export enum IpcChannels {
  FullscreenStatus = 'fullscreen-status',
  ToggleFullscreen = 'toggle-fullscreen',
  IsFullScreen = 'is-fullscreen',
  IsMaximized = 'is-maximized',
  MaximizedStatus = 'maximized-status',
  ToggleMaximize = 'toggle-maximize',
  ToggleMinimize = 'toggle-minimize',
  CloseWindow = 'close-window',
  ThemeChanged = 'theme-changed',
  UpdateNativeTheme = 'update-native-theme',
  HandleDownloads = 'handle-downloads',
  DownloadCompleted = 'download-completed',
  DownloadFailed = 'download-failed',
  UpdatePlayerState = 'update-player-state',
  SetTaskbarProgress = 'set-taskbar-progress',
  SetKeepAwake = 'set-keep-awake',
  PlayerStateListener = 'player-state-listener',
  SaveAppSettings = 'save-app-settings',
  CheckForUpdates = 'check-for-updates',
  DownloadUpdate = 'download-update',
  QuitAndInstall = 'quit-and-install',
  UpdateAvailable = 'update-available',
  UpdateNotAvailable = 'update-not-available',
  UpdateError = 'update-error',
  DownloadProgress = 'download-progress',
  UpdateDownloaded = 'update-downloaded',
  LocalLibraryState = 'local-library-state',
  LocalLibraryAddFolder = 'local-library-add-folder',
  LocalLibraryAddPath = 'local-library-add-path',
  LocalLibraryRemoveFolder = 'local-library-remove-folder',
  LocalLibraryRescan = 'local-library-rescan',
  LocalLibraryConnect = 'local-library-connect',
  LibraryOpen = 'library-open',
  LibraryRead = 'library-read',
  LibraryWrite = 'library-write',
  LibraryKeep = 'library-keep',
  MpvStatus = 'mpv-status',
  MpvProbe = 'mpv-probe',
  MpvSetEngine = 'mpv-set-engine',
  MpvRelaunch = 'mpv-relaunch',
  MpvDevices = 'mpv-devices',
  MpvCaps = 'mpv-caps',
  MpvLoad = 'mpv-load',
  MpvSetServerUrl = 'mpv-set-server-url',
  MpvSetPause = 'mpv-set-pause',
  MpvSeek = 'mpv-seek',
  MpvStop = 'mpv-stop',
  MpvSetSoftVolume = 'mpv-set-soft-volume',
  MpvSetHwVolume = 'mpv-set-hw-volume',
  MpvSetLoop = 'mpv-set-loop',
  MpvSetSpeed = 'mpv-set-speed',
  MpvSetNext = 'mpv-set-next',
  MpvEvent = 'mpv-event',
  FinishPlayback = 'finish-playback',
  PlaybackFinished = 'playback-finished',
  SaveQueueNow = 'save-queue-now',
  /** Settings → About: Electron, Chromium, Node and OS versions (read-only). */
  AppVersions = 'app-versions',
  /** Settings backup: the renderer's JSON text in; main asks where and writes it. */
  SettingsBackupSave = 'settings-backup-save',
  /** Settings backup: main asks which file, checks its size, returns its text. */
  SettingsBackupOpen = 'settings-backup-open',
  /** Settings → About → Performance info (0.7.1): display and GPU facts. */
  PerfSystemInfo = 'perf-system-info',
  /** Performance info: record a 10-second trace; resolves with its path. */
  PerfRecordTrace = 'perf-record-trace',
  /** Performance info: show the saved trace in the file manager. */
  PerfShowTrace = 'perf-show-trace',
  /** Player progress for resuming (0.7.1): written to a file by main. */
  ProgressSave = 'progress-save',
  /** Player progress for resuming: read once at start (sync). */
  ProgressLoad = 'progress-load',
  /** Sign-ins in the system's safe storage (0.8.0), read and answered at once. */
  SignInsLoad = 'sign-ins-load',
  SignInsSave = 'sign-ins-save',
  /** A keyring that was locked at the start has been opened. */
  SignInsOpened = 'sign-ins-opened',
  /** The mini player (0.8.1, mini-types.ts): open it, or close it. */
  MiniToggle = 'mini-toggle',
  /** Main → renderer: it is open and needs the state, or no longer. */
  MiniWanted = 'mini-wanted',
  MiniState = 'mini-state',
  /** Main → renderer: what somebody did in it. */
  MiniCommand = 'mini-command',
  /** What this desktop makes possible. */
  MiniAbilities = 'mini-abilities',
  /** Its size and place as on the first day. */
  MiniReset = 'mini-reset',
}

/** Settings → About → Performance info (0.7.1), read-only. */
export type PerfSystemInfo = {
  /** The display's refresh rate as the system reports it (0 = unknown). */
  displayHz: number
  /** Screen scale factor (1 = 100 %). */
  scaleFactor: number
  /** Chromium's gpu_compositing status, as it reports it ("unknown"
   * until the GPU process has reported in). */
  gpuCompositing: string
  /** 0.7.4: the screen (refresh, scale, place) is a guess: native Wayland
   * with more than one screen gives windows no position to match. */
  displayEstimated: boolean
  /** Linux only: how the window is shown. */
  displayServer: 'wayland' | 'x11' | null
  platform: 'linux' | 'win32' | 'other'
  /** e.g. "Linux 6.12.4" / "Windows 10.0.26100". */
  os: string
  electron: string
  chromium: string
  /** The screen holding the window: its place among the screens, and how many. */
  displayIndex: number
  displayCount: number
}

/** Why the main process asks for the queue to be saved right away. */
export type SaveQueueReason = 'sleep' | 'lock'

/** "builtin" = Chromium's audio (EQ, visualizer...); "mpv" = bit-perfect. */
export type AudioEngine = 'builtin' | 'mpv'

export type MpvEngineStatus = {
  /** Engine this session runs with (decided at launch). */
  sessionEngine: AudioEngine
  /** Engine chosen in Settings (used from the next launch). */
  savedEngine: AudioEngine
  available: boolean
  version: string | null
  binary: string | null
  /** Why mpv can't be used, in plain words. */
  problem: string | null
  /**
   * False until mpv has been checked: with the built-in engine it isn't at
   * launch (see probe()). available/version/problem mean nothing until then.
   */
  checked: boolean
  platform: 'linux' | 'win32' | 'other'
}

/**
 * exclusive: Rimelight can hold the device alone (ALSA hw on Linux, WASAPI
 * exclusive on Windows). bluetooth: re-encoded by Bluetooth. shared: the
 * system mixer.
 */
export type MpvDeviceKind = 'exclusive' | 'bluetooth' | 'shared'

export type MpvDevice = {
  /** Stable id, saved in settings. "system" = the system default. */
  key: string
  name: string
  kind: MpvDeviceKind
  /** e.g. "USB · full speed", "HDMI". */
  detail: string
}

export type MpvDeviceCaps = {
  rates: number[]
  depths: number[]
  /** null = not known yet (Windows learns it when the device first opens). */
  hwVolume: boolean | null
  /** Mixer control used for the hardware volume (Linux). */
  volumeControl: string | null
  /** Where the rates come from. */
  source: 'kernel' | 'probe' | 'none'
}

export type MpvLoadRequest = {
  /** From the current server or the local library server (safe-url.ts). */
  url: string
  /** Seconds to start at. */
  start: number
  paused: boolean
  deviceKey: string
  /** Output rate to convert to; 0 = the song's own rate. */
  samplerate: number
  /** mpv's own volume, 0-100 (100 = untouched). */
  softVolume: number
  /** Hardware volume to set before sound starts, in percent; null = leave. */
  hwVolume: number | null
  /** Set the hardware volume to about -40 dB first (new device). */
  quietStart: boolean
  loop: boolean
  speed: number
  /** How long the song is, as the server says; 0 = unknown. */
  length: number
}

/**
 * Gapless playback: the song to play right after `afterUrl` (the file mpv is
 * playing). mpv opens it ahead of time and starts it on the sample after the
 * current one ends, when the output format stays the same.
 */
export type MpvNextRequest = {
  songId: string
  url: string
  /** Output rate for it, as in MpvLoadRequest (0 = the song's own). */
  samplerate: number
  /** Only after this file; a message about another file is ignored. */
  afterUrl: string
  /** As in MpvLoadRequest. */
  length: number
}

export type MpvAudioParams = {
  rate: number
  format: string
  channels: number
  /** Bits the device runs at (Linux: from the kernel), 0 if unknown. */
  bits: number
}

export type MpvOutputState = {
  deviceKey: string
  deviceName: string
  /** Rimelight holds the device alone. */
  exclusive: boolean
  /** Why it fell back to normal (shared) playback. */
  fallback: null | 'busy' | 'refused'
  bluetooth: boolean
  /** The decoded song. */
  source: MpvAudioParams | null
  /** What the device receives. */
  output: MpvAudioParams | null
  /** The rate Rimelight asked for (0 = the song's own). */
  requestedRate: number
  softVolume: number
  /** The device has a hardware volume control (null = unknown). */
  hwVolume: boolean | null
  /** Current hardware level in percent, if any. */
  hwLevel: number | null
  hwDb: number | null
}

export type MpvEventPayload =
  | { type: 'time'; time: number }
  | { type: 'duration'; duration: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'loaded'; token: number }
  | { type: 'ended' }
  /** It ended before its end: the connection broke at `time`. */
  | { type: 'broken'; time: number }
  /** Gapless: the next song (MpvNextRequest.songId) took over from the last. */
  | { type: 'advanced'; token: number; songId: string }
  /** songId: a song that started gaplessly and then failed. */
  /** silent: the server never answered. */
  | { type: 'error'; message: string; songId?: string; silent?: boolean }
  | { type: 'output'; output: MpvOutputState }
  | { type: 'caps'; key: string; caps: MpvDeviceCaps }
  | { type: 'devices' }
  /** The device was let go (e.g. to check it); load again to continue. */
  | { type: 'released' }
  | { type: 'exit' }

/** Music folders on this computer, served to the app like a server. */
/** "name@address" → token; empty: in use, but not known. */
export type SignInTokens = Record<string, string>

export type SignInsLoaded = {
  tokens: SignInTokens
  /** Those of them that are in the protected file, read back. */
  stored: SignInTokens
  /** There are some, but the system's storage is locked. */
  closed: boolean
}

export type LocalLibraryState = {
  folders: string[]
  running: boolean
  url: string
  scanning: boolean
  scanned: number
  tracks: number
  albums: number
}

export type LocalLibraryConnection = {
  url: string
  username: string
  password: string
}

/** The library of an account on this computer (docs/library.md). */
export type LibraryOpened = {
  /** Names it in every question; one of another account is not answered. */
  lib: string
  /** What the last full read was made of; null: nothing is stored yet. */
  state: {
    serverVersion: string | null
    lastScan: string | null
    songs: number
    fullReadAt: number
    checkedAt: number
    participations: boolean
    coversLeft: number
    coversScan: string | null
    coversAt: number
  } | null
  songs: number
  /** Bytes on disk. */
  size: number
  /**
   * Nothing for this address, but this name has a library from another one:
   * open again with a LibraryProof.
   */
  others?: boolean
}

/** What a server says that no other one can say. */
export type LibraryProof = {
  lastScan: string | null
  playlists: { id: string; created: string | null }[]
}

export type LibraryAnswer =
  | { value: unknown }
  | { error: string }
  /** The file was damaged and is gone; a new one takes its place. */
  | { damaged: true }
  /** Another account is in use by now. */
  | { gone: true }

export type BackupSaveResult = 'saved' | 'cancelled' | 'error'

export type BackupOpenResult =
  | { status: 'ok'; text: string }
  | { status: 'cancelled' | 'too-big' | 'not-text' | 'error' }

/** Versions only the main process can read (Settings → About). */
export type AppVersions = {
  electron: string
  chromium: string
  node: string
  os: { type: string; arch: string; release: string }
  /** The name of a test build ("B"); null in a normal one. */
  test: string | null
}

export type OverlayColors = {
  color: string
  symbol: string
  bgColor: string
}

export type PlayerStatePayload = {
  isPlaying: boolean
  hasPrevious: boolean
  hasNext: boolean
  hasSonglist: boolean
}

export type PlayerStateListenerActions =
  | 'togglePlayPause'
  | 'skipBackwards'
  | 'skipForward'
  | 'toggleShuffle'
  | 'toggleRepeat'

export interface IRimelightAPI {
  mini: {
    /** Opens the mini player, or closes it. */
    toggle: () => void
    /** Whether it needs the state: told at once when it does already. */
    onWanted: (func: (wanted: boolean) => void) => void
    state: (state: MiniState, pictures: MiniPictureSources) => void
    onCommand: (func: (command: MiniCommand) => void) => void
    abilities: () => Promise<MiniAbilities>
    reset: () => void
  }
  enterFullScreen: () => void
  exitFullScreen: () => void
  isFullScreen: () => Promise<boolean>
  fullscreenStatusListener: (func: (status: boolean) => void) => void
  removeFullscreenStatusListener: () => void
  isMaximized: () => Promise<boolean>
  maximizedStatusListener: (func: (status: boolean) => void) => void
  removeMaximizedStatusListener: () => void
  toggleMaximize: (isMaximized: boolean) => void
  toggleMinimize: () => void
  closeWindow: () => void
  setTitleBarOverlayColors: (colors: OverlayColors) => void
  setNativeTheme: (isDark: boolean) => void
  downloadFile: (payload: IDownloadPayload) => void
  /** Once for the app: every download that ended, and whether it worked. */
  onDownloadEnded: (func: (fileId: string, ok: boolean) => void) => void
  updatePlayerState: (payload: PlayerStatePayload) => void
  /** Windows taskbar button progress: 0..1, or -1 to remove it. */
  setTaskbarProgress: (
    progress: number,
    mode: 'normal' | 'paused' | 'error' | 'none',
  ) => void
  /** Keep the computer from going to sleep (the screen can still turn off). */
  setKeepAwake: (on: boolean) => void
  playerStateListener: (
    func: (action: PlayerStateListenerActions) => void,
  ) => void
  /** Runs before the window closes for good (quit), then lets it close. */
  onFinishPlayback: (func: () => Promise<void>) => void
  /** System sleep or screen lock: save the queue now (queue handoff). */
  onSaveQueueNow: (func: (reason: SaveQueueReason) => void) => void
  saveAppSettings: (payload: ISettingPayload) => void
  checkForUpdates: () => Promise<UpdateCheckResult | null>
  downloadUpdate: () => void
  quitAndInstall: () => void
  onUpdateAvailable: (callback: (info: UpdateInfo) => void) => void
  onUpdateNotAvailable: (callback: () => void) => void
  onUpdateError: (callback: (error: string) => void) => void
  onDownloadProgress: (callback: (progress: ProgressInfo) => void) => void
  onUpdateDownloaded: (callback: (info: UpdateDownloadedEvent) => void) => void
  /** Settings → About: versions the renderer can't read itself. */
  appVersions: () => Promise<AppVersions>
  /**
   * Where the song was, for resuming after a restart (0.7.1). Kept in a file
   * by the main process: localStorage reaches the disk only every few
   * seconds, so a killed app lost the last of it.
   */
  progress: {
    save: (json: string) => void
    /** Sync: read once while the player store loads. */
    load: () => string | null
  }
  /** Performance info (0.7.1). */
  perf: {
    systemInfo: () => Promise<PerfSystemInfo>
    /** Records 10 s; resolves with the saved file's path. */
    recordTrace: () => Promise<string>
    showTrace: (file: string) => Promise<void>
  }
  settingsBackup: {
    /** Asks where to keep the file and writes the text there. */
    save: (text: string) => Promise<BackupSaveResult>
    /** Asks which file to open; at most 256 KB, UTF-8. */
    open: () => Promise<BackupOpenResult>
  }
  signIns: {
    load: () => SignInsLoaded
    /** What is safely stored now, read back; null: nothing was changed. */
    save: (tokens: SignInTokens) => Promise<SignInTokens | null>
    onOpened: (func: () => void) => void
  }
  localLibrary: {
    state: () => Promise<LocalLibraryState>
    addFolder: () => Promise<LocalLibraryState>
    addPath: (folder: string) => Promise<LocalLibraryState>
    removeFolder: (folder: string) => Promise<LocalLibraryState>
    rescan: () => Promise<LocalLibraryState>
    connect: () => Promise<LocalLibraryConnection>
  }
  library: {
    /** The library of "name@address"; null closes it, or it can't be used. */
    open: (
      account: string | null,
      proof?: LibraryProof,
    ) => Promise<LibraryOpened | null>
    read: (lib: string, op: string, args: unknown[]) => Promise<LibraryAnswer>
    write: (lib: string, op: string, args: unknown[]) => Promise<LibraryAnswer>
    /** Deletes the libraries of every account that isn't named. */
    keep: (accounts: string[]) => Promise<void>
  }
  mpv: {
    status: () => Promise<MpvEngineStatus>
    /** Checks mpv (`mpv --version`) if that hasn't happened this session. */
    probe: () => Promise<MpvEngineStatus>
    setEngine: (engine: AudioEngine) => Promise<MpvEngineStatus>
    relaunch: () => void
    devices: () => Promise<MpvDevice[]>
    caps: (key: string, force?: boolean) => Promise<MpvDeviceCaps | null>
    /** Resolves with a token that the "loaded" event repeats. */
    load: (request: MpvLoadRequest) => Promise<number>
    /** The server songs come from; mpv refuses songs from anywhere else. */
    setServerUrl: (url: string) => void
    setPause: (paused: boolean) => Promise<void>
    seek: (seconds: number) => Promise<void>
    stop: () => Promise<void>
    setSoftVolume: (volume: number) => Promise<void>
    setHwVolume: (key: string, percent: number) => Promise<number | null>
    setLoop: (loop: boolean) => Promise<void>
    setSpeed: (speed: number) => Promise<void>
    /** Gapless: the song after the current one (null = none). */
    setNext: (next: MpvNextRequest | null) => Promise<void>
    onEvent: (func: (event: MpvEventPayload) => void) => () => void
  }
}
