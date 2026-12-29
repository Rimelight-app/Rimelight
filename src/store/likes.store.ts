import { createWithEqualityFn } from 'zustand/traditional'
import type { ISong } from '@/types/responses/song'

interface LikesState {
  /** Songs liked, or no longer, in this session, by id. */
  overrides: Record<string, boolean>
}

/**
 * Session likes (0.8.2), like the ratings (ratings.store.ts): songs come from
 * many cached lists, so a changed like is kept here, and every heart and menu
 * reads it instead of asking for all those lists again. Written by the command
 * `likeSongs` (playback/commands.ts).
 */
export const useLikesStore = createWithEqualityFn<LikesState>()(() => ({
  overrides: {},
}))

type LikedSong = Pick<ISong, 'id' | 'starred'>

const liked = ({ overrides }: LikesState, { id, starred }: LikedSong) =>
  overrides[id] ?? typeof starred === 'string'

export const isLiked = (song: LikedSong) =>
  liked(useLikesStore.getState(), song)

/** Are they all liked? */
export const useSongsLiked = (songs: LikedSong[]) =>
  useLikesStore((state) => songs.every((song) => liked(state, song)))

export function rememberLikes(ids: string[], on: boolean) {
  const overrides = { ...useLikesStore.getState().overrides }
  for (const id of ids) overrides[id] = on
  useLikesStore.setState({ overrides })
}

/** Liked on another device, or not: what was chosen here no longer counts. */
export function forgetLikes(ids: string[]) {
  const { overrides } = useLikesStore.getState()
  const gone = ids.filter((id) => id in overrides)
  if (!gone.length) return
  const left = { ...overrides }
  for (const id of gone) delete left[id]
  useLikesStore.setState({ overrides: left })
}
