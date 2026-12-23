import { shallow } from 'zustand/shallow'
import { createWithEqualityFn } from 'zustand/traditional'

/** The right-hand panel and fullscreen: what is open. Not saved. */
export interface PanelsState {
  mainDrawerState: boolean
  queueState: boolean
  lyricsState: boolean
  isFullscreen: boolean
}

export const usePanelsStore = createWithEqualityFn<PanelsState>()(
  () => ({
    mainDrawerState: false,
    queueState: false,
    lyricsState: false,
    isFullscreen: false,
  }),
  shallow,
)

/**
 * Every way into and out of the right-hand panel goes through here (0.7.5):
 * two clicks in one moment can't leave the panel open with neither tab.
 */
export const showPanel = (tab: 'lyrics' | 'queue' | null) =>
  usePanelsStore.setState({
    mainDrawerState: tab !== null,
    queueState: tab === 'queue',
    lyricsState: tab === 'lyrics',
  })

export const toggleQueuePanel = () => {
  const { mainDrawerState, queueState } = usePanelsStore.getState()
  showPanel(mainDrawerState && queueState ? null : 'queue')
}

export const toggleLyricsPanel = () => {
  const { mainDrawerState, lyricsState } = usePanelsStore.getState()
  showPanel(mainDrawerState && lyricsState ? null : 'lyrics')
}

export const setFullscreen = (isFullscreen: boolean) =>
  usePanelsStore.setState({ isFullscreen })
