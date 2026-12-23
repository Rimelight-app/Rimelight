import { httpClientOrThrow } from '@/api/httpClient'
import { liked } from '@/library'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'

/** Hearts change only when the server said so; a failure is told in a pill. */
async function save(path: '/star' | '/unstar', id: string) {
  try {
    await httpClientOrThrow<SubsonicResponse>(path, {
      method: 'GET',
      query: { id },
    })
    await liked(id, path === '/star')
    return true
  } catch (error) {
    // Loaded here: the pill needs the player, and the player needs this file.
    const { tellProblem } = await import('./server-message')
    tellProblem(error)
    return false
  }
}

const starItem = (id: string) => save('/star', id)

const unstarItem = (id: string) => save('/unstar', id)

interface HandleStarItem {
  id: string
  starred: boolean
}

async function handleStarItem({ id, starred }: HandleStarItem) {
  return starred ? unstarItem(id) : starItem(id)
}

export const star = {
  starItem,
  unstarItem,
  handleStarItem,
}
