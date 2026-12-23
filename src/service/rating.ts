import { httpClient } from '@/api/httpClient'
import { rated } from '@/library'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'

/** Sets a 1–5 rating on a song, album or artist; 0 removes it. */
async function setRating(id: string, stars: number) {
  const rating = Math.max(0, Math.min(5, Math.round(stars)))
  const response = await httpClient<SubsonicResponse>('/setRating', {
    method: 'GET',
    query: { id, rating },
  })

  const ok = response?.data?.status === 'ok'
  if (ok) await rated(id, rating)
  return ok
}

export const rating = {
  setRating,
}
