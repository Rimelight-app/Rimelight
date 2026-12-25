import { titleBar } from '../../../src/design/tokens'

export const DEFAULT_TITLE_BAR_HEIGHT = 43

export const titleBarOverlay: Electron.TitleBarOverlay = {
  ...titleBar,
  height: DEFAULT_TITLE_BAR_HEIGHT,
}
