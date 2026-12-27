import LastFmIcon from '@/app/components/icons/last-fm'
import MusicbrainzIcon from '@/app/components/icons/musicbrainz'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useTranslation } from '@/i18n'
import { sanitizeHtml } from '@/utils/sanitize'

interface InfoPanelProps {
  title: string
  bio?: string
  lastFmUrl?: string
  musicBrainzId?: string
}

const containerClasses =
  'flex flex-col items-start gap-1 rounded-lg border p-5 text-left text-sm transition-all bg-background-foreground'

export default function InfoPanel({
  title,
  bio,
  lastFmUrl,
  musicBrainzId,
}: InfoPanelProps) {
  const { t } = useTranslation()

  if (!bio) return null

  return (
    <div className={containerClasses} id="artist-biography">
      <h3 className="scroll-m-20 mb-2 text-2xl font-semibold tracking-tight">
        {t('album.info.about', { name: title })}
      </h3>
      <p
        className="html leading-6 text-muted-foreground"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(bio) }}
      />

      <div className="flex w-full mt-2 gap-2">
        {lastFmUrl && (
          <SimpleTooltip text={t('album.info.lastfm')}>
            <a
              target="_blank"
              rel="nofollow noreferrer"
              href={lastFmUrl}
              className="p-2 hover:bg-black/10 dark:hover:bg-white/10 rounded-full"
            >
              <LastFmIcon className="w-6 h-6 fill-foreground" />
            </a>
          </SimpleTooltip>
        )}

        {musicBrainzId && (
          <SimpleTooltip text={t('album.info.musicbrainz')}>
            <a
              target="_blank"
              rel="nofollow noreferrer"
              href={`https://musicbrainz.org/artist/${musicBrainzId}`}
              className="p-2 hover:bg-black/10 dark:hover:bg-white/10 rounded-full"
            >
              <MusicbrainzIcon className="w-6 h-6 fill-foreground" />
            </a>
          </SimpleTooltip>
        )}
      </div>
    </div>
  )
}
