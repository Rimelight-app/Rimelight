import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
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
import { useCloseOnNavigate } from '@/app/hooks/use-close-on-navigate'
import { useTranslation } from '@/i18n'
import { removeSongs } from '@/service/playlist-order'
import { tellProblem } from '@/service/server-message'
import { usePlaylistRemoveSong } from '@/store/playlists.store'
import { queryKeys } from '@/utils/queryKeys'

export function RemoveSongFromPlaylistDialog() {
  const { t } = useTranslation()
  const { confirmDialogState, setConfirmDialogState, actionData } =
    usePlaylistRemoveSong()
  useCloseOnNavigate(confirmDialogState, () => setConfirmDialogState(false))

  const { playlistId, places, shown } = actionData
  const count = places.length

  const queryClient = useQueryClient()

  const updateMutation = useMutation({
    mutationFn: () => removeSongs(playlistId, places, shown),
    onSuccess: (removed) => {
      // It has said why not.
      if (!removed) return
      queryClient.invalidateQueries({
        queryKey: [queryKeys.playlist.single, playlistId],
      })
      toast.success(t('playlist.form.removeSong.toast.success', { count }))
    },
    onError: tellProblem,
  })

  return (
    <AlertDialog
      open={confirmDialogState}
      onOpenChange={(state) => setConfirmDialogState(state)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('playlist.form.removeSong.title', { count })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('playlist.form.removeSong.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('logout.dialog.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => updateMutation.mutate()}>
            {t('playlist.form.removeSong.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
