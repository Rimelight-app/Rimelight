import type { SyntheticEvent } from 'react'
import { OptionsButtons } from '@/app/components/options/buttons'
import { MenuRatingRow } from '@/app/components/rating/menu-rating-row'
import { ContextMenuSeparator } from '@/app/components/ui/context-menu'
import { useOptions } from '@/app/hooks/use-options'
import { likeSongs } from '@/playback/commands'
import { radioAvailable, radioOnline, startRadio } from '@/service/radio'
import { useAppStore } from '@/store/app.store'
import { isLiked, useSongsLiked } from '@/store/likes.store'
import { ISong } from '@/types/responses/song'
import { AddToPlaylistSubMenu } from './add-to-playlist'
import { GoTo } from './go-to'

/**
 * What the menu can take its songs out of. It is told so by the list it was
 * opened in, and never looks at the open page: behind the queue that may be a
 * playlist, too.
 */
export type SongsFrom =
  | {
      playlist: string
      /** It is shown in its own order; without one the song is there already. */
      toTop?: () => void
      toEnd?: () => void
    }
  | { queue: () => void }

interface SongMenuOptionsProps {
  variant: 'context' | 'dropdown'
  /** Neither in a playlist nor in the queue: nothing to take them out of. */
  from?: SongsFrom
  /** One song, or all the selected ones. */
  songs: ISong[]
  /** Their places in the page's list. */
  places: number[]
  /** After an entry was chosen. */
  done?: () => void
}

/** The menu of a song, and of several selected ones: the same everywhere. */
export function SongMenuOptions({
  variant,
  from,
  songs,
  places,
  done,
}: SongMenuOptionsProps) {
  const {
    playNext,
    playLast,
    createNewPlaylist,
    addToPlaylist,
    removeSongFromPlaylist,
    startDownload,
    openSongInfo,
  } = useOptions()
  const { hidePlaylistsSection, hideFavoritesSection } = useAppStore(
    (s) => s.pages,
  )
  const liked = useSongsLiked(songs)

  const [song] = songs
  const one = songs.length === 1
  const ids = songs.map((s) => s.id)
  const radioSeed = { kind: 'song' as const, id: song.id, name: song.title }

  /** What an entry does. The click stays in the menu. */
  const on = (action: () => void) => (e: SyntheticEvent) => {
    e.stopPropagation()
    action()
    done?.()
  }

  return (
    <>
      <OptionsButtons.PlayNext
        variant={variant}
        onClick={on(() => playNext(songs))}
      />
      <OptionsButtons.PlayLast
        variant={variant}
        onClick={on(() => playLast(songs))}
      />
      {one && radioAvailable(radioSeed) && (
        <OptionsButtons.StartRadio
          variant={variant}
          disabled={!radioOnline()}
          onClick={on(() => startRadio(radioSeed, song))}
        />
      )}
      {(!hidePlaylistsSection || from) && <ContextMenuSeparator />}
      {!hidePlaylistsSection && (
        <OptionsButtons.AddToPlaylistOption variant={variant}>
          <AddToPlaylistSubMenu
            type={variant}
            newPlaylistFn={() => {
              createNewPlaylist(song.title, songs)
              done?.()
            }}
            addToPlaylistFn={(playlist) => {
              addToPlaylist(playlist, songs)
              done?.()
            }}
          />
        </OptionsButtons.AddToPlaylistOption>
      )}
      {one && from && 'toTop' in from && (
        <>
          <OptionsButtons.MoveToTop
            variant={variant}
            disabled={!from.toTop}
            onClick={on(() => from.toTop?.())}
          />
          <OptionsButtons.MoveToEnd
            variant={variant}
            disabled={!from.toEnd}
            onClick={on(() => from.toEnd?.())}
          />
        </>
      )}
      {from && 'queue' in from && (
        <OptionsButtons.RemoveFromQueue
          variant={variant}
          onClick={on(from.queue)}
        />
      )}
      {from && 'playlist' in from && (
        <OptionsButtons.RemoveFromPlaylist
          variant={variant}
          onClick={on(() =>
            removeSongFromPlaylist(from.playlist, places, songs),
          )}
        />
      )}
      {one && <GoTo variant={variant} song={song} done={done} />}
      <ContextMenuSeparator />
      {!hideFavoritesSection && (
        <OptionsButtons.Like
          variant={variant}
          liked={one && liked}
          several={!one}
          // Every one of them is liked already.
          disabled={!one && liked}
          onClick={on(() =>
            one
              ? likeSongs(ids, !liked)
              : likeSongs(
                  songs.filter((s) => !isLiked(s)).map((s) => s.id),
                  true,
                ),
          )}
        />
      )}
      <MenuRatingRow songs={songs} />
      {one && (
        <>
          <OptionsButtons.Download
            variant={variant}
            onClick={on(() => startDownload(song.id))}
          />
          <ContextMenuSeparator />
          <OptionsButtons.SongInfo
            variant={variant}
            onClick={on(() => openSongInfo(song.id))}
          />
        </>
      )}
    </>
  )
}
