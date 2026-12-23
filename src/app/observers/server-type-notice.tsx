import { useEffect, useState } from 'react'
import { isSupportedServer, queryServerInfo } from '@/api/queryServerInfo'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/app/components/ui/alert-dialog'
import { Button } from '@/app/components/ui/button'
import { useTranslation } from '@/i18n'
import { signInMessage } from '@/service/sign-in'
import { useAppSettings, useAppStore } from '@/store/app.store'

/**
 * Somebody who was signed in to another kind of server before 0.8.0 is told
 * so at the start, instead of finding pages that half work. The server itself
 * is asked: the saved kind can be wrong, because up to 0.7.5 one failed
 * request was enough to save a Navidrome server as "subsonic". The sign-in is
 * kept, and without an answer nothing is said.
 */
export function ServerTypeNotice() {
  const { t } = useTranslation()
  const { setCurrentPage, setOpenDialog } = useAppSettings()
  const { url, isServerConfigured } = useAppStore((s) => s.data)
  const [type, setType] = useState<string | null>(null)

  useEffect(() => {
    setType(null)
    if (!isServerConfigured || !url) return
    let current = true
    queryServerInfo(url).then((info) => {
      if (!current || !info) return
      if (!isSupportedServer(info.type)) {
        setType(info.type)
        return
      }
      if (useAppStore.getState().data.serverType !== info.type)
        useAppStore.setState((state) => {
          state.data.serverType = info.type
        })
    })
    return () => {
      current = false
    }
  }, [url, isServerConfigured])

  if (type === null) return null

  return (
    <AlertDialog open>
      <AlertDialogContent className="max-w-[500px]" data-testid="wrong-server">
        <AlertDialogHeader>
          <AlertDialogTitle>{t('server.notNavidrome.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {signInMessage({ why: 'not-navidrome', type })}{' '}
            {t('server.notNavidrome.kept')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={() => setType(null)}>
            {t('server.notNavidrome.close')}
          </Button>
          <Button
            onClick={() => {
              setType(null)
              setCurrentPage('servers')
              setOpenDialog(true)
            }}
          >
            {t('server.notNavidrome.servers')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
