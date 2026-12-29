import { queryClient } from '@/lib/queryClient'
import { useAppStore } from '@/store/app.store'
import { useLikesStore } from '@/store/likes.store'
import { useRatingsStore } from '@/store/ratings.store'
import { forgetConnection } from './connection'
import { dismissUndo } from './queue-undo'

/**
 * What belongs to the signed-in account ends with it (0.7.5). Signing in as
 * somebody else, or to another server, drops every loaded list and page: a
 * reply still on its way for the old account has nowhere to arrive, and the
 * new account never sees the old one's results, errors or messages first.
 * (Changing between saved servers reloads the window and needs none of this.)
 */
const account = () => {
  const { url, username } = useAppStore.getState().data
  return `${username ?? ''}@${url ?? ''}`
}

export function watchAccount() {
  let now = account()
  return useAppStore.subscribe(() => {
    const next = account()
    if (next === now) return
    now = next
    queryClient.cancelQueries()
    queryClient.clear()
    // The same song may be liked by one of them only.
    useLikesStore.setState({ overrides: {} })
    useRatingsStore.setState({ overrides: {} })
    dismissUndo()
    forgetConnection()
  })
}
