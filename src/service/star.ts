import { httpClient } from '@/api/httpClient'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'

async function starItem(id: string) {
  const result = await httpClient<SubsonicResponse>('/star', {
    method: 'GET',
    query: {
      id,
    },
  })
  return result?.data?.status === 'ok'
}

async function unstarItem(id: string) {
  const result = await httpClient<SubsonicResponse>('/unstar', {
    method: 'GET',
    query: {
      id,
    },
  })
  return result?.data?.status === 'ok'
}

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
