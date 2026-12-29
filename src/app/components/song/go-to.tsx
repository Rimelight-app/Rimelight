import { Disc3, MicVocal } from 'lucide-react'
import { MenuItemFactory } from '@/app/components/options/menu-item-factory'
import { SubMenuFactory } from '@/app/components/options/sub-menu-factory'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { useTranslation } from '@/i18n'
import { router } from '@/routes/router'
import { ROUTES } from '@/routes/routesList'
import { usePlayerStore } from '@/store/player.store'
import type { ISong } from '@/types/responses/song'

/**
 * "Go to album" and "Go to artist" in a song's menu (0.8.2). Left out on the
 * very page they lead to, and for what the server names without an id.
 */
interface GoToProps {
  variant: 'context' | 'dropdown'
  song: ISong
  done?: () => void
}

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

export function GoToAlbum({ variant, song, done }: GoToProps) {
  const { t } = useTranslation()
  const { albumId } = song
  if (!albumId || isHere('album', albumId)) return null
  return (
    <MenuItemFactory
      variant={variant}
      icon={<Disc3 className={ICON} />}
      label={t('options.goToAlbum')}
      onClick={(e: React.SyntheticEvent) => {
        e.stopPropagation()
        done?.()
        open(ROUTES.ALBUM.PAGE(albumId))
      }}
    />
  )
}

/** As many as fit without a scrollbar. */
const MOST = 8

export function GoToArtist({ variant, song, done }: GoToProps) {
  const { t } = useTranslation()
  const named = song.artists?.length
    ? song.artists
    : [{ id: song.artistId ?? '', name: song.artist }]
  const artists = named.filter(
    ({ id }, i) =>
      id && named.findIndex((a) => a.id === id) === i && !isHere('artist', id),
  )
  const go = (id: string) => (e: React.SyntheticEvent) => {
    e.stopPropagation()
    done?.()
    open(ROUTES.ARTIST.PAGE(id))
  }
  const icon = <MicVocal className={ICON} />
  const label = t('options.goToArtist')

  if (!artists.length) return null
  if (artists.length === 1)
    return (
      <MenuItemFactory
        variant={variant}
        icon={icon}
        label={label}
        onClick={go(artists[0].id)}
      />
    )
  const names = artists.map(({ id, name }) => (
    <MenuItemFactory
      key={id}
      variant={variant}
      icon={null}
      label={name}
      onClick={go(id)}
    />
  ))
  return (
    <SubMenuFactory variant={variant} icon={icon} label={label}>
      {artists.length > MOST ? (
        <ScrollArea className="my-1 h-[296px]" type="always">
          <div className="pl-1 pr-3.5">{names}</div>
        </ScrollArea>
      ) : (
        <div className="p-1">{names}</div>
      )}
    </SubMenuFactory>
  )
}
