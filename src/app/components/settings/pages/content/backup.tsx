import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import {
  Content,
  ContentItem,
  ContentItemTitle,
  Header,
  HeaderDescription,
  HeaderTitle,
  Root,
} from '@/app/components/settings/section'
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
import {
  exportBackup,
  NOT_RIMELIGHT,
  parseBackup,
  question,
  type Restore,
  signInLine,
  skippedLine,
  summary,
} from '@/service/settings-backup'
import {
  activeServer,
  appInfo,
  applySnapshot,
  capabilities,
  hasSavedServer,
  readSnapshot,
} from '@/service/settings-backup-stores'
import { openServerPrefill } from '@/store/server-prefill.store'
import { isDesktop } from '@/utils/desktop'
import { changeLines } from './backup-labels'

const pill =
  'glass-chip h-8 rounded-full px-4 text-[13px] text-white/80 transition-colors hover:bg-white/[0.14] disabled:opacity-40'

/**
 * Settings → Content → Back up and restore (0.6.7): the settings to a file
 * and back, in the file format Rimelight for Android shares. Desktop app
 * only (the web build isn't shipped; it has no file dialogs here).
 */
export function BackupContent() {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  // The file's text and what it would change (read again on Restore).
  const [pending, setPending] = useState<{
    text: string
    restore: Restore
  } | null>(null)

  if (!isDesktop() || !window.api?.settingsBackup) return null

  async function save() {
    setBusy(true)
    try {
      const text = exportBackup(
        readSnapshot(),
        activeServer(),
        appInfo(),
        new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      )
      const res = await window.api.settingsBackup.save(text)
      if (res === 'saved') toast.success(t('settings.backup.toasts.saved'))
      else if (res === 'error')
        toast.error(t('settings.backup.toasts.saveFailed'))
    } catch {
      toast.error(t('settings.backup.toasts.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function open() {
    setBusy(true)
    try {
      const res = await window.api.settingsBackup.open()
      if (res.status === 'cancelled') return
      if (res.status === 'error') {
        toast.error(t('settings.backup.toasts.readFailed'))
        return
      }
      if (res.status !== 'ok') {
        // Over 256 KB, or not UTF-8 text.
        toast.error(NOT_RIMELIGHT)
        return
      }
      const r = parseBackup(
        res.text,
        readSnapshot(),
        hasSavedServer(),
        capabilities(),
      )
      if (!r.ok) {
        toast.error(r.message)
        return
      }
      setPending({ text: res.text, restore: r.restore })
    } catch {
      toast.error(t('settings.backup.toasts.readFailed'))
    } finally {
      setBusy(false)
    }
  }

  function restore() {
    if (!pending) return
    const { text } = pending
    setPending(null)
    // Read again against the settings as they are now, then write it all.
    const r = parseBackup(
      text,
      readSnapshot(),
      hasSavedServer(),
      capabilities(),
    )
    if (!r.ok) {
      toast.error(r.message)
      return
    }
    try {
      applySnapshot(r.restore.next)
    } catch {
      toast.error(t('settings.backup.toasts.restoreFailed'))
      return
    }
    toast.success(t('settings.backup.toasts.restored'))
    if (r.restore.prefill) openServerPrefill(r.restore.prefill)
  }

  const r = pending?.restore
  const lines = r ? changeLines(t, r.changes) : []
  const skipped = r ? skippedLine(r) : null

  return (
    <Root>
      <Header>
        <HeaderTitle>{t('settings.backup.group')}</HeaderTitle>
        <HeaderDescription>
          {t('settings.backup.description')}
        </HeaderDescription>
      </Header>
      <Content data-testid="backup-group">
        <ContentItem>
          <ContentItemTitle>{t('settings.backup.save')}</ContentItemTitle>
          <button
            type="button"
            className={pill}
            disabled={busy}
            onClick={save}
            data-testid="backup-save"
          >
            {t('settings.backup.saveButton')}
          </button>
        </ContentItem>
        <ContentItem>
          <ContentItemTitle>{t('settings.backup.restore')}</ContentItemTitle>
          <button
            type="button"
            className={pill}
            disabled={busy}
            onClick={open}
            data-testid="backup-restore"
          >
            {t('settings.backup.restoreButton')}
          </button>
        </ContentItem>
        <p className="text-[12px] text-muted-foreground">
          {t('settings.backup.note')}
        </p>
      </Content>

      <AlertDialog
        open={!!pending}
        onOpenChange={(o) => {
          if (!o) setPending(null)
        }}
      >
        <AlertDialogContent data-testid="backup-preview">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.backup.preview.title')}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                {r && (
                  <>
                    <p
                      className="text-base font-medium text-foreground"
                      data-testid="backup-question"
                    >
                      {question(r)}
                    </p>
                    <p data-testid="backup-summary">{summary(r)}</p>
                    {lines.length > 0 && (
                      <ul
                        className="max-h-64 space-y-1 overflow-y-auto text-foreground"
                        data-testid="backup-changes"
                      >
                        {lines.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    )}
                    {r.prefill && <p>{signInLine(r.prefill)}</p>}
                    {skipped && (
                      <p className="text-xs" data-testid="backup-skipped">
                        {skipped}
                      </p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="backup-cancel">
              {t('settings.backup.preview.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={restore} data-testid="backup-apply">
              {t('settings.backup.preview.restore')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Root>
  )
}
