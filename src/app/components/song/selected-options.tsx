import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/app/components/ui/context-menu'
import { useTranslation } from '@/i18n'
import { ISong } from '@/types/responses/song'
import { SongMenuOptions, type SongsFrom } from './menu-options'

interface SelectedSongsProps {
  from?: SongsFrom
  songs: ISong[]
  /** Their places in the page's list. */
  places: number[]
  /** Selects nothing. */
  clear: () => void
}

/** The menu of the selected rows, and how many they are. */
export function SelectedSongsMenuOptions({
  from,
  songs,
  places,
  clear,
}: SelectedSongsProps) {
  const { t } = useTranslation()

  return (
    <>
      <SongMenuOptions
        variant="context"
        from={from}
        songs={songs}
        places={places}
        done={clear}
      />
      <ContextMenuSeparator />
      <ContextMenuItem disabled inset>
        {t('table.menu.selectedCount', { count: songs.length })}
      </ContextMenuItem>
    </>
  )
}
