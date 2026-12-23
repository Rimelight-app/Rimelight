import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'react-toastify'
import {
  Content,
  ContentItem,
  ContentItemForm,
  ContentItemTitle,
  ContentSeparator,
  Header,
  HeaderDescription,
  HeaderTitle,
  Root,
} from '@/app/components/settings/section'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { readAgain, useLibraryStore } from '@/library'
import { rescanLibrary } from '@/service/rescan'
import dateTime from '@/utils/dateTime'
import { fmtBytes, fmtInt } from '@/utils/libraryStats'

const pill =
  'glass-chip inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-white/80 transition-colors hover:bg-white/[0.14] hover:text-white disabled:opacity-40'

/** The library on this computer (docs/library.md): how it is, and Read again. */
function OnThisComputer() {
  const { t } = useTranslation()
  const { lib, state, songs, size, progress } = useLibraryStore()
  const [, tick] = useState(0)
  const k = 'rimelight.library'
  const checkedAt = state?.checkedAt ?? 0

  // "2 minutes ago" goes on while the page is open.
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // "Music on this computer" has no copy: it is one.
  if (!lib) return null

  const busy = progress.kind === 'reading' || progress.kind === 'checking'
  const status =
    progress.kind === 'reading'
      ? t(`${k}.reading`, {
          songs: fmtInt(progress.songs),
          of: fmtInt(progress.of),
        })
      : checkedAt
        ? t(`${k}.status`, {
            count: songs,
            songs: fmtInt(songs),
            size: fmtBytes(Math.max(size, 1024 ** 2)),
            ago: dateTime(checkedAt).fromNow(),
          })
        : progress.kind === 'serverScans' || progress.kind === 'failed'
          ? t(`${k}.${progress.kind}`)
          : t(`${k}.notYet`)

  return (
    <>
      <ContentItem>
        <ContentItemTitle info={t(`${k}.info`)}>
          {t(`${k}.label`)}
        </ContentItemTitle>
        <ContentItemForm>
          <button
            type="button"
            className={pill}
            disabled={busy}
            onClick={readAgain}
            data-testid="library-read-again"
          >
            <RefreshCw
              className={cn('size-3.5', busy && 'animate-spin')}
              strokeWidth={1.75}
            />
            {t(`${k}.button`)}
          </button>
        </ContentItemForm>
      </ContentItem>
      <p
        className="text-[12px] tabular-nums text-white/60"
        data-testid="library-status"
      >
        {status}
      </p>
    </>
  )
}

/** Settings → Servers: scan the current library for new songs and lyrics. */
export function RescanLibrarySettings() {
  const { t } = useTranslation()
  const [scanning, setScanning] = useState(false)
  const k = 'rimelight.rescan'

  async function rescan() {
    setScanning(true)
    const result = await rescanLibrary()
    setScanning(false)

    if (!result.ok) {
      toast.error(t(`${k}.failed`))
      return
    }
    const added =
      result.before !== null && result.after !== null
        ? result.after - result.before
        : null
    toast.success(
      added && added > 0 ? t(`${k}.doneNew`, { count: added }) : t(`${k}.done`),
    )
  }

  return (
    <Root>
      <Header>
        <HeaderTitle>{t(`${k}.group`)}</HeaderTitle>
        <HeaderDescription>{t(`${k}.description`)}</HeaderDescription>
      </Header>
      <Content>
        <ContentItem>
          <ContentItemTitle info={t(`${k}.info`)}>
            {t(`${k}.label`)}
          </ContentItemTitle>
          <ContentItemForm>
            <button
              type="button"
              className={pill}
              disabled={scanning}
              onClick={rescan}
              data-testid="rescan-library"
            >
              <RefreshCw
                className={cn('size-3.5', scanning && 'animate-spin')}
                strokeWidth={1.75}
              />
              {scanning ? t(`${k}.scanning`) : t(`${k}.button`)}
            </button>
          </ContentItemForm>
        </ContentItem>
        <OnThisComputer />
      </Content>
      <ContentSeparator />
    </Root>
  )
}
