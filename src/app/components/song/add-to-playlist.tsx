import { useQuery } from '@tanstack/react-query'
import { CommandItem } from 'cmdk'
import { PlusIcon } from 'lucide-react'
import { KeyboardEvent } from 'react'
import { NoPlaylistsMessage } from '@/app/components/playlist/empty-message'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandList,
} from '@/app/components/ui/command'
import { ContextMenuItem } from '@/app/components/ui/context-menu'
import { DropdownMenuItem } from '@/app/components/ui/dropdown-menu'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { useLookAt } from '@/app/hooks/use-look-at'
import { useTranslation } from '@/i18n'
import { problemText } from '@/service/server-message'
import { subsonic } from '@/service/subsonic'
import type { Playlist } from '@/types/responses/playlist'
import { queryKeys } from '@/utils/queryKeys'

interface AddToPlaylistSubMenuProps {
  newPlaylistFn: () => void
  addToPlaylistFn: (playlist: Playlist) => void
  type?: 'context' | 'dropdown'
}

export function AddToPlaylistSubMenu({
  newPlaylistFn,
  addToPlaylistFn,
  type = 'dropdown',
}: AddToPlaylistSubMenuProps) {
  const { t } = useTranslation()

  useLookAt('playlists')
  const { data: playlists, error } = useQuery({
    queryKey: [queryKeys.playlist.all],
    queryFn: subsonic.playlists.getAll,
  })

  function avoidTypeAhead(e: KeyboardEvent<HTMLInputElement>) {
    const avoidKeys = ['ArrowLeft', 'ArrowRight', 'Escape']

    if (avoidKeys.includes(e.key) || e.key.length === 1) {
      e.stopPropagation()
    }
  }

  return (
    <>
      <Command>
        <CommandInput
          placeholder={t('options.playlist.search')}
          onKeyDown={avoidTypeAhead}
        />
        <div className="p-1 border-b">
          {type === 'dropdown' ? (
            <DropdownMenuItem
              className="flex p-1 items-center h-10"
              onClick={newPlaylistFn}
              autoFocus={false}
            >
              <PlusIcon className="w-4 h-4 mr-2 ml-1" />
              <span>{t('options.playlist.create')}</span>
            </DropdownMenuItem>
          ) : (
            <ContextMenuItem
              className="flex p-1 items-center h-10"
              onClick={newPlaylistFn}
              autoFocus={false}
            >
              <PlusIcon className="w-4 h-4 mr-2 ml-1" />
              <span>{t('options.playlist.create')}</span>
            </ContextMenuItem>
          )}
        </div>
        {/* Ends above the round corners: nothing cuts it off there. */}
        <ScrollArea className="h-[296px] mb-1" type="always">
          <CommandList className="max-h-fit max-w-[298px]">
            <CommandEmpty className="p-1">
              {error && !playlists ? (
                <p className="px-2 py-1 text-sm">{problemText(error)}</p>
              ) : (
                <NoPlaylistsMessage />
              )}
            </CommandEmpty>
            <CommandGroup>
              {playlists &&
                playlists.map((playlist) => (
                  <CommandItem
                    key={playlist.id}
                    value={playlist.name}
                    className="mr-1.5"
                  >
                    {type === 'dropdown' ? (
                      <DropdownMenuItem
                        className="truncate h-10"
                        onClick={() => addToPlaylistFn(playlist)}
                      >
                        <span className="truncate pl-1">{playlist.name}</span>
                      </DropdownMenuItem>
                    ) : (
                      <ContextMenuItem
                        className="truncate h-10"
                        onClick={() => addToPlaylistFn(playlist)}
                      >
                        <span className="truncate pl-1">{playlist.name}</span>
                      </ContextMenuItem>
                    )}
                  </CommandItem>
                ))}
            </CommandGroup>
          </CommandList>
        </ScrollArea>
      </Command>
    </>
  )
}
