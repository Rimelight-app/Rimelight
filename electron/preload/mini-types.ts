/**
 * What the main window, the main process and the mini player's window (0.8.1)
 * say to each other. The main window owns the sound, the queue and the
 * position; the small one only shows them and sends commands back.
 */

/** Settings → Desktop → Mini player. */
export type MiniSettings = {
  keepOnTop: boolean
  /** Minimize Rimelight when it opens. */
  minimizeMain: boolean
  lyrics: boolean
  nextSongs: boolean
  wheelVolume: boolean
  snap: boolean
  /** Linux. */
  allWorkspaces: boolean
}

/**
 * The playback clock (src/service/playback-clock-rules.ts), but on the
 * computer's time: each window counts its own time from its own start.
 */
export type MiniClock = {
  at: number
  from: number
  rate: number
  adjust: number
  adjustMs: number
}

export type MiniNextSong = {
  /** Its place in the queue, and its key there. */
  index: number
  key: string
  title: string
  artist: string
  cover: string | null
}

export type MiniState = {
  song: {
    id: string
    title: string
    artist: string
    /** Names a picture that comes on its own (MiniPicture). */
    cover: string | null
  } | null
  playing: boolean
  duration: number
  clock: MiniClock
  canSeek: boolean
  /** null: the heart is hidden in Settings. */
  liked: boolean | null
  shuffle: boolean
  canShuffle: boolean
  /** Off, all, one. */
  repeat: 0 | 1 | 2
  hasPrev: boolean
  hasNext: boolean
  volume: number
  volumeFixed: boolean
  /** Only synced ones, in milliseconds; null: there are none. */
  lyrics: { time: number; text: string }[] | null
  next: MiniNextSong[]
  look: {
    theme: 'glass' | 'liquid-glass'
    backdrop: 'off' | 'dim' | 'normal' | 'vivid'
    reduceEffects: boolean
  }
  settings: MiniSettings
}

/** Where the main process finds the pictures; never goes to the small window:
 * the addresses contain the sign-in token. */
export type MiniPictureSources = Record<
  string,
  { row: string; header: string; full: string }
>

/** A picture as data. `url` null: it can't be had. */
export type MiniPicture = {
  cover: string
  size: 'row' | 'large'
  url: string | null
}

/** What the desktop makes possible; the window's page and Settings show it. */
export type MiniAbilities = {
  /** false: this desktop didn't let a window stay on top. */
  onTop: boolean
  snap: boolean
  workspaces: boolean
  /** The page moves the window itself; false: the cover and title are what the
   * desktop moves it by. */
  ownDrag: boolean
  /** The page has its own handles for the size (Hyprland). */
  ownResize: boolean
  /** How round the desktop cuts the window's corners, in px. */
  corners: number
}

export type MiniCommand =
  | { do: 'playPause' }
  | { do: 'next' }
  | { do: 'previous' }
  | { do: 'like' }
  | { do: 'shuffle' }
  | { do: 'repeat' }
  | { do: 'seek'; seconds: number }
  /** A wheel or key step. */
  | { do: 'volume'; up: boolean }
  /** This entry of the queue, if it is still there. */
  | { do: 'play'; index: number; key: string }
  | { do: 'keepOnTop'; on: boolean }
  | { do: 'back' }

/** From the page about its own window; the main process answers them alone. */
export type MiniWindowEvent =
  /** The page has drawn what it got. */
  | { window: 'ready' }
  /** Pressed at this point of the window and moved. */
  | { window: 'drag'; x: number; y: number }
  | { window: 'dragging' }
  /** Let go here, on the screen. */
  | { window: 'dropped'; x: number; y: number }
  | { window: 'resize'; width: number; height: number }

export type MiniToPage =
  | { state: MiniState }
  | { picture: MiniPicture }
  | { abilities: MiniAbilities }
  /** A short line, for example why it can't stay on top here. */
  | { notice: 'notOnTop' }

export const MINI_CHANNEL = 'mini'

/** window.mini in the small window (electron/preload/mini.ts). */
export type MiniWindowApi = {
  on: (listener: (message: MiniToPage) => void) => void
  send: (message: MiniCommand | MiniWindowEvent) => void
}
