import { create } from 'zustand'
import { usePlayerStore } from '@/store/player.store'
import type { ISong } from '@/types/responses/song'
import { keysOf, type RemovedEntry } from '@/utils/queue-entries'
import { viewAccount } from '@/utils/view-memory'

/**
 * Removing one song from the queue, and taking that back (0.7.5). One step,
 * for this session only: the message above the player bar offers Undo until
 * it goes, another song is removed, or the queue is changed in any other way.
 */
/** Sent with the entry's key once a song is back, for the list to go to it. */
export const QUEUE_RESTORED = 'rimelight:queue-restored'

type Offer = {
  id: number
  removed: RemovedEntry<ISong>
  /** The account it belongs to: signing in as somebody else ends it. */
  account: string
}

export const useQueueUndo = create<{ offer: Offer | null }>()(() => ({
  offer: null,
}))

let serial = 0
let unwatch: (() => void) | null = null

export function dismissUndo() {
  unwatch?.()
  unwatch = null
  if (useQueueUndo.getState().offer) useQueueUndo.setState({ offer: null })
}

const applies = ({ account, removed }: Offer) => {
  const { songlist, playerState } = usePlayerStore.getState()
  return (
    account === viewAccount() &&
    playerState.mediaType === 'song' &&
    keysOf(songlist.currentList) === removed.left
  )
}

export function removeFromQueue(queueKey: string) {
  dismissUndo()
  const removed = usePlayerStore.getState().actions.removeQueueEntry(queueKey)
  if (!removed) return false
  const offer = { id: ++serial, removed, account: viewAccount() }
  useQueueUndo.setState({ offer })
  // The next song starting, a like or a rating leave the order as it is;
  // anything else means the place it came from may no longer exist.
  unwatch = usePlayerStore.subscribe((s, prev) => {
    if (
      (s.songlist.currentList !== prev.songlist.currentList ||
        s.playerState.mediaType !== prev.playerState.mediaType) &&
      !applies(offer)
    )
      dismissUndo()
  })
  return true
}

/** Puts the song back. Its key, or null when that is no longer possible. */
export function undoRemove() {
  const { offer } = useQueueUndo.getState()
  dismissUndo()
  if (!offer || !applies(offer)) return null
  const { actions } = usePlayerStore.getState()
  if (!actions.restoreQueueEntry(offer.removed)) return null
  const key = offer.removed.entry.queueKey ?? null
  window.dispatchEvent(new CustomEvent(QUEUE_RESTORED, { detail: key }))
  return key
}
