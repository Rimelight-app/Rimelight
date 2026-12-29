import { Disc3, MicVocal } from 'lucide-react'
import type { SyntheticEvent } from 'react'
import { MenuItemFactory } from '@/app/components/options/menu-item-factory'
import { SubMenuFactory } from '@/app/components/options/sub-menu-factory'
import { ContextMenuSeparator } from '@/app/components/ui/context-menu'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { useTranslation } from '@/i18n'
import { router } from '@/routes/router'
import { ROUTES } from '@/routes/routesList'
import { usePlayerStore } from '@/store/player.store'
import type { ISong } from '@/types/responses/song'

/** The page is on screen: nothing to go to. Not behind the fullscreen player. */
const isHere = (page: 'album' | 'artist', id: string) =>
  !usePlayerStore.getState().fullscreen.isFullscreen &&
  router.state.matches.some(
    ({ route, params }) => route.id === page && params[`${page}Id`] === id,
  )

/** Closes what lies over the page, as an artist's link in a list does. */
function open(path: string) {
  const { fullscreen, playerState, actions } = usePlayerStore.getState()
  if (playerState.mainDrawerState) actions.closeDrawer()
  if (fullscreen.isFullscreen) fullscreen.setIsFullscreen(false)
  router.navigate(path)
}

const ICON = 'mr-2 h-4 w-4'
/** So many names fit without a scrollbar. */
const MOST = 8

interface GoToProps {
  variant: 'context' | 'dropdown'
  song: ISong
  done?: () => void
}

/**
 * "Go to album" and "Go to artist" in a song's menu (0.8.2). Left out on the
 * very page they lead to, and for what the server names without an id.
 */
export function GoTo({ variant, song, done }: GoToProps) {
  const { t } = useTranslation()
  const album = Boolean(song.albumId) && !isHere('album', song.albumId)
  const named = song.artists?.length
    ? song.artists
    : [{ id: song.artistId ?? '', name: song.artist }]
  const artists = named.filter(
    ({ id }, i) =>
      id && named.findIndex((a) => a.id === id) === i && !isHere('artist', id),
  )
  if (!album && !artists.length) return null

  const go = (path: string) => (e: SyntheticEvent) => {
    e.stopPropagation()
    done?.()
    open(path)
  }
  const icon = <MicVocal className={ICON} />
  const label = t('options.goToArtist')
  const names = artists.map(({ id, name }) => (
    <MenuItemFactory
      key={id}
      variant={variant}
      icon={null}
      label={name}
      onClick={go(ROUTES.ARTIST.PAGE(id))}
    />
  ))

  return (
    <>
      <ContextMenuSeparator />
      {album && (
        <MenuItemFactory
          variant={variant}
          icon={<Disc3 className={ICON} />}
          label={t('options.goToAlbum')}
          onClick={go(ROUTES.ALBUM.PAGE(song.albumId))}
        />
      )}
      {artists.length === 1 && (
        <MenuItemFactory
          variant={variant}
          icon={icon}
          label={label}
          onClick={go(ROUTES.ARTIST.PAGE(artists[0].id))}
        />
      )}
      {artists.length > 1 && (
        <SubMenuFactory variant={variant} icon={icon} label={label}>
          {artists.length > MOST ? (
            <ScrollArea className="my-1 h-[296px]" type="always">
              <div className="pl-1 pr-3.5">{names}</div>
            </ScrollArea>
          ) : (
            <div className="p-1">{names}</div>
          )}
        </SubMenuFactory>
      )}
    </>
  )
}
