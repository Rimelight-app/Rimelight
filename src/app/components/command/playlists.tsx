import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Cover } from '@/app/components/cover'
import { Dot } from '@/app/components/dot'
import { ImageLoader } from '@/app/components/image-loader'
import { CommandGroup, CommandItem } from '@/app/components/ui/command'
import { useLookAt } from '@/app/hooks/use-look-at'
import { useTranslation } from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { problemText } from '@/service/server-message'
import { subsonic } from '@/service/subsonic'
import { Playlist } from '@/types/responses/playlist'
import { convertSecondsToHumanRead } from '@/utils/convertSecondsToTime'
import { COVER_SIZE } from '@/utils/cover-size'
import { queryKeys } from '@/utils/queryKeys'
import { CommandItemProps } from './command-menu'

export function CommandPlaylists({ runCommand }: CommandItemProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  useLookAt('playlists')
  const { data: playlists, error } = useQuery({
    queryKey: [queryKeys.playlist.all],
    queryFn: subsonic.playlists.getAll,
  })

  if (error && !playlists)
    return <p className="px-4 py-3 text-center text-sm">{problemText(error)}</p>
  if (!playlists || playlists.length === 0) return null

  return (
    <CommandGroup heading={t('sidebar.playlists')}>
      {playlists.map((playlist) => (
        <CommandItem
          key={playlist.id}
          value={playlist.name}
          onSelect={() =>
            runCommand(() => navigate(ROUTES.PLAYLIST.PAGE(playlist.id)))
          }
        >
          <PlaylistItem playlist={playlist} />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

function PlaylistItem({ playlist }: { playlist: Playlist }) {
  const { t } = useTranslation()

  const hasSongs = playlist.songCount > 0
  const duration = convertSecondsToHumanRead(playlist.duration)

  const songCount = hasSongs
    ? t('playlist.songCount', { count: playlist.songCount })
    : null

  const playlistDuration = hasSongs
    ? t('playlist.duration', { duration })
    : null

  return (
    <div className="truncate flex items-center gap-2">
      <ImageLoader id={playlist.coverArt} type="playlist" size={COVER_SIZE.row}>
        {(src) => (
          <div className="size-12 min-w-12 overflow-hidden rounded bg-accent shadow-cover-list">
            <Cover
              src={src}
              alt={playlist.name}
              className="size-full object-cover text-transparent"
            />
          </div>
        )}
      </ImageLoader>
      <div className="truncate">
        <p className="truncate">{playlist.name}</p>
        <div className="flex items-center text-xs text-muted-foreground">
          <span>{songCount}</span>
          {hasSongs && <Dot className="text-muted-foreground" />}
          <span>{playlistDuration}</span>
        </div>
      </div>
    </div>
  )
}
