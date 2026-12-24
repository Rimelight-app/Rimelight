import {
  StickyHeader,
  StickyHeaderButton,
  StickyHeaderContent,
  StickyHeaderImage,
  StickyHeaderTexts,
} from '@/app/components/sticky-header'
import { useIsPlaylistPlaying, usePlayerActions } from '@/store/player.store'
import { PlaybackSource } from '@/types/playerContext'
import { PlaylistWithEntries } from '@/types/responses/playlist'

interface PlaylistStickyHeaderProps {
  playlist: PlaylistWithEntries
}

export function PlaylistStickyHeader({ playlist }: PlaylistStickyHeaderProps) {
  const { isPlaylistActive, isPlaylistPlaying } = useIsPlaylistPlaying(
    playlist.id,
  )
  const { setSongList, togglePlayPause } = usePlayerActions()

  function handlePlayButton() {
    if (isPlaylistActive) {
      togglePlayPause()
    } else {
      const playbackSource: PlaybackSource = {
        id: playlist.id,
        name: playlist.name,
        type: 'playlist',
      }
      setSongList(playlist.entry, 0, false, playbackSource)
    }
  }

  return (
    <StickyHeader key={playlist.id}>
      <StickyHeaderButton
        isPlaying={isPlaylistPlaying}
        onClick={handlePlayButton}
      />

      <StickyHeaderContent>
        <StickyHeaderImage
          id={playlist.coverArt}
          type="album"
          size="700"
          alt={playlist.name}
        />

        <StickyHeaderTexts title={playlist.name} subtitle={playlist.comment} />
      </StickyHeaderContent>
    </StickyHeader>
  )
}
