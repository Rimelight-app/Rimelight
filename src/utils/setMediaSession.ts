import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { usePlayerStore } from '@/store/player.store'
import { ISong } from '@/types/responses/song'
import { COVER_SIZE } from '@/utils/cover-size'

/** The system takes the one that suits it. */
const artworkSizes = [COVER_SIZE.row, COVER_SIZE.card, COVER_SIZE.full]

function removeMediaSession() {
  if (!navigator.mediaSession) return

  navigator.mediaSession.metadata = null
}

/**
 * The OS media controls only take http(s), data: or blob: images, so a song
 * without a cover gets the default cover as a data: URL (its own chunk,
 * loaded the first time it's needed).
 */
let defaultArtwork: Promise<string> | null = null
function defaultArtworkDataUrl() {
  defaultArtwork ??= import('@/assets/default_album_art.png?inline').then(
    (m) => m.default,
  )
  return defaultArtwork
}

async function setMediaSession(song: ISong) {
  if (!navigator.mediaSession) return

  const artwork: MediaImage[] = song.coverArt
    ? artworkSizes.map((size) => ({
        src: getSimpleCoverArtUrl(song.coverArt, 'song', size),
        sizes: [size, size].join('x'),
        type: 'image/jpeg',
      }))
    : [
        {
          src: await defaultArtworkDataUrl(),
          sizes: '800x800',
          type: 'image/png',
        },
      ]

  // Another song may have started while the default cover loaded.
  const { songlist } = usePlayerStore.getState()
  const current = songlist.currentList[songlist.currentSongIndex]
  if (current && current.id !== song.id) return

  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title,
    artist: song.artist,
    album: song.album,
    artwork,
  })
}

function setPlaybackState(state: boolean | null) {
  if (!navigator.mediaSession) return

  if (state === null) navigator.mediaSession.playbackState = 'none'

  if (state) {
    navigator.mediaSession.playbackState = 'playing'
  } else {
    navigator.mediaSession.playbackState = 'paused'
  }
}

function setHandlers() {
  const { mediaSession } = navigator
  if (!mediaSession) return

  const state = usePlayerStore.getState()
  const { togglePlayPause, playNextSong, playPrevSong } = state.actions

  mediaSession.setActionHandler('seekbackward', null)
  mediaSession.setActionHandler('seekforward', null)

  mediaSession.setActionHandler('play', () => togglePlayPause())
  mediaSession.setActionHandler('pause', () => togglePlayPause())
  mediaSession.setActionHandler('previoustrack', () => playPrevSong())
  mediaSession.setActionHandler('nexttrack', () => playNextSong())
}

export const manageMediaSession = {
  removeMediaSession,
  setMediaSession,
  setPlaybackState,
  setHandlers,
}
