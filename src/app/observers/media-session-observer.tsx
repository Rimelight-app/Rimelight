import { useEffect, useRef } from 'react'
import { usePlayerIsPlaying, usePlayerSonglist } from '@/store/player.store'
import { appName } from '@/utils/appName'
import { manageMediaSession } from '@/utils/setMediaSession'

export function MediaSessionObserver() {
  const isPlaying = usePlayerIsPlaying()
  const { currentList, currentSongIndex } = usePlayerSonglist()

  const song = currentList[currentSongIndex] ?? null

  // Play / pause only changes the playback state: no new metadata, so the
  // OS media controls don't fetch the cover again.
  useEffect(() => {
    manageMediaSession.setPlaybackState(isPlaying)
  }, [isPlaying])

  // What is playing, by id (a starred or rated song is the same song).
  const itemKey = song ? song.id : null
  const latest = useRef(song)
  latest.current = song
  const metadataFor = useRef<string | null>(null)

  // Metadata once per item, when it first plays (as before: nothing is
  // shown for a queue that was restored paused).
  useEffect(() => {
    if (itemKey === null) {
      metadataFor.current = null
      manageMediaSession.removeMediaSession()
      return
    }
    if (!isPlaying || metadataFor.current === itemKey) return
    metadataFor.current = itemKey
    if (latest.current) manageMediaSession.setMediaSession(latest.current)
  }, [itemKey, isPlaying])

  // The window title: the song while playing, the app name otherwise.
  useEffect(() => {
    const song = latest.current
    const title =
      itemKey !== null && isPlaying && song
        ? `${song.artist} - ${song.title}`
        : appName
    if (document.title !== title) document.title = title
  }, [itemKey, isPlaying])

  return null
}
