import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/app/components/ui/alert-dialog'
import { buttonVariants } from '@/app/components/ui/button'
import { useCloseOnNavigate } from '@/app/hooks/use-close-on-navigate'
import { useTranslation } from '@/i18n'
import { usePlaylistAlreadyThere } from '@/store/playlists.store'
import { fmtInt } from '@/utils/numbers'

/**
 * Asked before a song goes into a playlist that has it already (0.8.2). Until
 * it is answered nothing is added.
 */
export function AlreadyThereDialog() {
  const { t } = useTranslation()
  const { open, question, close } = usePlaylistAlreadyThere()
  useCloseOnNavigate(open, close)

  const { playlist, songs, there, add } = question ?? {
    playlist: { name: '' },
    songs: [],
    there: 0,
  }
  const others = question?.others ?? []
  const one = songs.length === 1
  const k = 'rimelight.playlistEdit.already'
  const text = one
    ? t(`${k}.one`, { song: songs[0].title, playlist: playlist.name })
    : others.length
      ? t(`${k}.some`, {
          there: fmtInt(there),
          count: songs.length,
          playlist: playlist.name,
        })
      : t(`${k}.all`, { count: songs.length, playlist: playlist.name })

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && close()}>
      <AlertDialogContent data-testid="already-there">
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${k}.title`)}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {text}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('logout.dialog.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            className={
              others.length ? buttonVariants({ variant: 'outline' }) : undefined
            }
            onClick={() => add?.(songs)}
          >
            {t(one ? `${k}.addAnyway` : `${k}.addAll`)}
          </AlertDialogAction>
          {others.length > 0 && (
            <AlertDialogAction onClick={() => add?.(others)}>
              {t(`${k}.addOthers`, { count: others.length })}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
