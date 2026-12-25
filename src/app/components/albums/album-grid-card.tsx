import clsx from 'clsx'
import { memo } from 'react'
import { EqualizerBars } from '@/app/components/icons/equalizer-bars'
import { ImageLoader } from '@/app/components/image-loader'
import { PreviewCard } from '@/app/components/preview-card/card'
import { ROUTES } from '@/routes/routesList'
import { orTell } from '@/service/server-message'
import { subsonic } from '@/service/subsonic'
import { useIsAlbumPlaying, usePlayerActions } from '@/store/player.store'
import { Albums } from '@/types/responses/album'

type AlbumCardProps = {
  album: Albums
}

function AlbumCard({ album }: AlbumCardProps) {
  const { setSongList, togglePlayPause } = usePlayerActions()
  const { isAlbumActive, isAlbumPlaying } = useIsAlbumPlaying(album.id)

  async function playCurrentAlbum() {
    const response = await orTell(subsonic.albums.getOne(album.id))

    if (response) {
      setSongList(response.song, 0, false, {
        id: response.id,
        name: response.name,
        type: 'album',
      })
    }
  }

  function handlePlayPause() {
    if (isAlbumActive) {
      togglePlayPause()
    } else {
      playCurrentAlbum()
    }
  }

  return (
    <PreviewCard.Root>
      <PreviewCard.ImageWrapper
        link={ROUTES.ALBUM.PAGE(album.id)}
        name={album.name}
      >
        <ImageLoader id={album.coverArt} type="album">
          {(src) => <PreviewCard.Image src={src} alt={album.name} />}
        </ImageLoader>
        {isAlbumPlaying ? (
          <PreviewCard.PauseButton onClick={handlePlayPause} />
        ) : (
          <PreviewCard.PlayButton onClick={handlePlayPause} />
        )}
      </PreviewCard.ImageWrapper>
      <PreviewCard.InfoWrapper>
        <div className="flex items-center gap-1">
          {isAlbumPlaying && (
            <EqualizerBars size={14} className="mb-0.5 text-primary" />
          )}
          <PreviewCard.Title
            link={ROUTES.ALBUM.PAGE(album.id)}
            className={clsx(isAlbumPlaying && 'text-primary')}
          >
            {album.name}
          </PreviewCard.Title>
        </div>
        <PreviewCard.Subtitle
          enableLink={album.artistId !== undefined}
          link={ROUTES.ARTIST.PAGE(album.artistId ?? '')}
        >
          {album.artist}
        </PreviewCard.Subtitle>
      </PreviewCard.InfoWrapper>
    </PreviewCard.Root>
  )
}

export const AlbumGridCard = memo(AlbumCard)
