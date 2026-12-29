import {
  Content,
  ContentItem,
  Header,
  HeaderDescription,
  Root,
} from '@/app/components/settings/section'
import { Badge } from '@/app/components/ui/badge'
import githubIcon from '@/assets/icons/github-mark-white.svg'
import versions from '@/data/version-history.json'
import { useTranslation } from '@/i18n'
import { getAppInfo } from '@/utils/appName'
import dateTime from '@/utils/dateTime'

interface Version {
  version: string
  /** None while it isn't released. */
  date: string | null
  /** One to three, for somebody who uses the app. */
  points: string[]
  /** Whose idea something in it was: a name on GitHub. */
  credit?: string
}

/** Newest first, like the changelog (tools/dev-rig/version-history-unit.mjs). */
const ALL: Version[] = versions
const RENAMED = ALL.findIndex(({ version }) => version === '0.6.1')

/**
 * Settings → Version history (0.8.2, an idea of @dimovvv1): what each version
 * brought, in a few words. Bundled with Settings: no request.
 */
export function VersionHistory() {
  const { t } = useTranslation()
  const { url } = getAppInfo()

  return (
    <div className="space-y-4" data-testid="history-page">
      <Versions list={ALL.slice(0, RENAMED)} />
      <Root>
        <Header>
          <HeaderDescription>{t('versionHistory.clearPlay')}</HeaderDescription>
        </Header>
        <Versions list={ALL.slice(RENAMED)} />
      </Root>
      {/* The same button as "View on GitHub" in About. */}
      <a
        href={`${url}/releases`}
        target="_blank"
        rel="noreferrer"
        data-testid="history-changelog"
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-4 text-[12px] font-semibold text-ink hover:bg-white"
      >
        <img src={githubIcon} alt="" className="size-3.5 invert" />
        {t('versionHistory.changelog')}
      </a>
    </div>
  )
}

function Versions({ list }: { list: Version[] }) {
  const { t } = useTranslation()
  const { version: installed } = getAppInfo()

  return (
    <Content role="list">
      {list.map(({ version, date, points, credit }) => (
        <ContentItem
          key={version}
          role="listitem"
          className="items-start"
          data-testid={`history-${version}`}
        >
          <div className="w-24 shrink-0 space-y-1">
            <p className="text-sm font-semibold leading-snug text-foreground">
              {version}
            </p>
            {date && (
              <p className="text-xs leading-snug text-muted-foreground">
                {dateTime(date).format('ll')}
              </p>
            )}
            {version === installed && (
              <Badge variant="neutral">{t('versionHistory.installed')}</Badge>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            {points.map((point) => (
              <p key={point} className="text-sm leading-snug text-foreground">
                {point}
              </p>
            ))}
            {credit && (
              <a
                href={`https://github.com/${credit}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs leading-snug text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                {t('versionHistory.ideaBy', { name: credit })}
              </a>
            )}
          </div>
        </ContentItem>
      ))}
    </Content>
  )
}
