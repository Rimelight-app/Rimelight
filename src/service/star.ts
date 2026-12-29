import { httpClientOrThrow } from '@/api/httpClient'
import { liked } from '@/library'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'

/** Hearts change only when the server said so; a failure is told in a pill. */
async function saveAll(ids: string[], on: boolean) {
  try {
    // In the body: many ids are too long for an address.
    await httpClientOrThrow<SubsonicResponse>(on ? '/star' : '/unstar', {
      method: 'POST',
      body: new URLSearchParams(ids.map((id) => ['id', id])),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeLimit: ids.length > 100 ? 'long' : 'normal',
    })
    await liked(ids, on)
    return true
  } catch (error) {
    // Loaded here: the pill needs the player, and the player needs this file.
    const { tellProblem } = await import('./server-message')
    tellProblem(error)
    return false
  }
}

const starItem = (id: string) => saveAll([id], true)

const unstarItem = (id: string) => saveAll([id], false)

interface HandleStarItem {
  id: string
  starred: boolean
}

async function handleStarItem({ id, starred }: HandleStarItem) {
  return starred ? unstarItem(id) : starItem(id)
}

export const star = {
  saveAll,
  starItem,
  unstarItem,
  handleStarItem,
}
