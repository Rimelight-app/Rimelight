import {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  Rectangle,
  screen,
} from 'electron'
import { electron } from '../../../package.json'
import { RimelightStore } from './store'

interface ExtraOptions {
  /** Should we automatically maximize the window, if it was last closed maximized. Defaults to `true`. */
  supportMaximize?: boolean
}

interface State {
  /** `undefined`: no window was ever saved. */
  displayBounds?: Rectangle
  /** The saved height of loaded state. */
  height: number
  /** `true` if the window state was saved while the window was maximized. `undefined` if the state has not been saved yet. */
  isMaximized?: boolean
  /** The saved width of loaded state. */
  width: number
  /** The saved x coordinate of the loaded state. `undefined` if the state has not been saved yet. */
  x?: number
  /** The saved y coordinate of the loaded state. `undefined` if the state has not been saved yet. */
  y?: number
}

const { minWidth, minHeight, firstWidth, firstHeight } = electron.window

const windowStore = new RimelightStore<State>({
  name: 'window',
  defaults: {
    width: minWidth,
    height: minHeight,
    x: 0,
    y: 0,
  },
})

const eventHandlingDelay = 100

/** By now the desktop has given a new window its place and size. */
const settledDelay = 1000

/** The largest part of the screen's free area that a first window takes. */
const FIRST_PART = 0.9

/**
 * The very first window (0.8.2): large enough to show what the app is, in the
 * middle of the screen. Until 0.8.1 it had the smallest size and stood in the
 * corner. On a tiling desktop the desktop decides.
 */
function firstWindow(): Rectangle {
  const area = screen.getPrimaryDisplay().workArea
  const side = (wish: number, least: number, room: number) =>
    Math.max(least, Math.min(wish, Math.round(room * FIRST_PART)))
  const width = side(firstWidth, minWidth, area.width)
  const height = side(firstHeight, minHeight, area.height)
  return {
    x: area.x + Math.max(0, Math.round((area.width - width) / 2)),
    y: area.y + Math.max(0, Math.round((area.height - height) / 2)),
    width,
    height,
  }
}

function hasBounds(state: State) {
  return (
    state &&
    Number.isInteger(state.x) &&
    Number.isInteger(state.y) &&
    Number.isInteger(state.width) &&
    state.width > 0 &&
    Number.isInteger(state.height) &&
    state.height > 0
  )
}

function validateState(state: State) {
  const isValid = state && (hasBounds(state) || state.isMaximized)
  if (!isValid) {
    return null
  }

  if (hasBounds(state) && state.displayBounds) {
    return ensureWindowVisibleOnSomeDisplay(state)
  }

  return state
}

function ensureWindowVisibleOnSomeDisplay(state: State) {
  const visible = screen.getAllDisplays().some((display) => {
    return windowWithinBounds(state, display.bounds)
  })

  if (!visible) {
    // Window is partially or fully not visible now.
    // Reset it to safe defaults.
    return null
  }

  // 0.7.4: the saved size comes from getBounds(), which is already in
  // logical (DIP) pixels, the same unit the window is created with. It used
  // to be divided by the screen's scale factor again, so at 125 % or 150 %
  // the window came back smaller after every restart (down to the minimum
  // size). Only keep it within the screen it is restored on.
  const display = screen.getDisplayMatching({
    x: state.x!,
    y: state.y!,
    width: state.width,
    height: state.height,
  })
  const area = display.workArea
  return {
    ...state,
    width: Math.min(state.width, area.width),
    height: Math.min(state.height, area.height),
  }
}

function windowWithinBounds(state: State, bounds: Rectangle) {
  return (
    state.x! >= bounds.x &&
    state.y! >= bounds.y &&
    state.x! + state.width <= bounds.x + bounds.width &&
    state.y! + state.height <= bounds.y + bounds.height
  )
}

function refineOptionsAndState(
  options: BrowserWindowConstructorOptions & ExtraOptions,
): BrowserWindowConstructorOptions & { isMaximized?: boolean } {
  const { ...restOriginalOptions } = options

  let savedState: State | null = null

  try {
    savedState = windowStore.store
  } catch {}

  if (!savedState) return restOriginalOptions
  if (!savedState.displayBounds && !savedState.isMaximized)
    return { ...restOriginalOptions, ...firstWindow() }

  savedState = validateState(savedState)

  if (!savedState) return restOriginalOptions

  const { x, y, width, height, isMaximized } = savedState

  return { ...restOriginalOptions, x, y, width, height, isMaximized }
}

export class StatefulBrowserWindow extends BrowserWindow {
  private stateChangeTimer?: ReturnType<typeof setTimeout>

  private state: State | null = null

  /**
   * What this window was asked to be when it opened, and what the desktop made
   * of it (0.7.5). The two can differ by a few pixels: at 125 % scale not
   * every size exists on the screen. Saving the result as the next wish let
   * the window grow a little on every start.
   */
  private asked: Partial<Rectangle> = {}
  private given: Rectangle | null = null
  private givenTimer?: ReturnType<typeof setTimeout>

  constructor(options: BrowserWindowConstructorOptions & ExtraOptions) {
    const { supportMaximize } = options

    const newOptions = refineOptionsAndState(options)

    super(newOptions)

    const {
      x,
      y,
      width = minWidth,
      height = minHeight,
      isMaximized,
    } = newOptions

    this.state = { x, y, width, height, isMaximized }
    this.asked = { x, y, width, height }
    this.givenTimer = setTimeout(() => {
      if (!this.isDestroyed() && this.isNormal()) this.given = this.getBounds()
    }, settledDelay)

    this.manage(supportMaximize)
  }

  private manage(supportMaximize?: boolean) {
    if (supportMaximize && this.state?.isMaximized) {
      this.maximize()
    }

    this.on('resize', this.stateChangeHandler)
    this.on('move', this.stateChangeHandler)
    this.on('close', this.closeHandler)
    this.on('closed', this.closedHandler)
  }

  private unmanage() {
    clearTimeout(this.stateChangeTimer)
    clearTimeout(this.givenTimer)

    this.removeListener('resize', this.stateChangeHandler)
    this.removeListener('move', this.stateChangeHandler)
    this.removeListener('close', this.closeHandler)
    this.removeListener('closed', this.closedHandler)
  }

  private stateChangeHandler() {
    // Handles both 'resize' and 'move'
    clearTimeout(this.stateChangeTimer)
    this.stateChangeTimer = setTimeout(() => {
      this.updateState()
      this.saveState()
    }, eventHandlingDelay)
  }

  private closedHandler() {
    // Unregister listeners and save state
    this.unmanage()
    this.saveState()
  }

  private closeHandler() {
    this.updateState()
  }

  private updateState() {
    try {
      const winBounds = this.getBounds()
      if (this.isNormal()) {
        const given = this.given
        for (const k of ['x', 'y', 'width', 'height'] as const) {
          // As it opened: the wish is what is saved, not its rounding.
          this.state![k] =
            given && winBounds[k] === given[k]
              ? (this.asked[k] ?? winBounds[k])
              : winBounds[k]
        }
      }
      this.state!.isMaximized = this.isMaximized()
      this.state!.displayBounds = screen.getDisplayMatching(winBounds).bounds
    } catch {}
  }

  private saveState() {
    try {
      if (!this.state) return

      windowStore.set({ ...this.state })
    } catch (error) {
      console.log('Unable to save window position to store.', error)
    }
  }
}
