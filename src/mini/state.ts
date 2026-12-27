import { create } from 'zustand'
import { playbackClock } from '@/service/playback-clock'
import type {
  MiniAbilities,
  MiniCommand,
  MiniState,
  MiniToPage,
  MiniWindowApi,
  MiniWindowEvent,
} from '../../electron/preload/mini-types'

/**
 * What the mini player's page knows (0.8.1): the main window's state as it
 * arrived, and the pictures of its covers. It keeps nothing of its own that
 * could differ from the app.
 */

declare global {
  interface Window {
    /** electron/preload/mini.ts */
    mini?: MiniWindowApi
  }
}

export const send = (message: MiniCommand | MiniWindowEvent) =>
  window.mini?.send(message)

type Pictures = Record<string, { row?: string; large?: string | null }>

interface Page {
  /** null until the first state is there. */
  state: MiniState | null
  abilities: MiniAbilities
  pictures: Pictures
  /** The desktop doesn't let it stay on top. */
  notOnTop: boolean
}

export const usePage = create<Page>()(() => ({
  state: null,
  abilities: {
    onTop: true,
    snap: true,
    workspaces: true,
    ownDrag: true,
    ownResize: false,
    corners: 8,
  },
  pictures: {},
  notOnTop: false,
}))

/** Only what is shown or comes next: pictures are large. */
function wanted(pictures: Pictures, state: MiniState): Pictures {
  const names = [state.song, ...state.next].map((s) => s?.cover)
  const gone = Object.keys(pictures).filter((name) => !names.includes(name))
  if (!gone.length) return pictures
  const rest = { ...pictures }
  for (const name of gone) delete rest[name]
  return rest
}

function receive(message: MiniToPage) {
  if ('state' in message) {
    const { state } = message
    // From the computer's time to this window's own.
    const { at, ...clock } = state.clock
    playbackClock.show({ ...clock, at: at - Date.now() + performance.now() })
    usePage.setState((s) => ({ state, pictures: wanted(s.pictures, state) }))
  } else if ('picture' in message) {
    const { cover, size, url } = message.picture
    usePage.setState((s) => ({
      pictures: {
        ...s.pictures,
        [cover]: {
          ...s.pictures[cover],
          // What was there may stay until a new one comes.
          [size]: url ?? s.pictures[cover]?.[size] ?? null,
        },
      },
    }))
  } else if ('abilities' in message)
    usePage.setState({ abilities: message.abilities })
  else if (message.notice === 'notOnTop') usePage.setState({ notOnTop: true })
}

export function listen() {
  window.mini?.on(receive)
}
