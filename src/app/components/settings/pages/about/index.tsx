import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Globe } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import licenceText from '@/../LICENSE.txt?raw'
import { RimelightLogo } from '@/app/components/glass/logo'
import {
  Content,
  ContentItem,
  ContentItemTitle,
  Header,
  HeaderTitle,
  Root,
} from '@/app/components/settings/section'
import githubIcon from '@/assets/icons/github-mark-white.svg'
import { useTranslation } from '@/i18n'
import {
  type AppVersions,
  debugInfo,
  type EngineInfo,
  licenceSummary,
  serverLine,
} from '@/service/about-rules'
import { subsonic } from '@/service/subsonic'
import { useMpvRuntime } from '@/store/bitperfect.store'
import { getAppInfo } from '@/utils/appName'
import { isDesktop } from '@/utils/desktop'
import { queryKeys } from '@/utils/queryKeys'
import { PerformanceInfo } from './performance-info'

/** Read once, at build time (the licence text is bundled). */
const LICENCE = licenceSummary(licenceText)

/** How long "Copied" stays on the button. */
const COPIED_MS = 2000

/**
 * Settings → About (0.6.7), like the phone's About window: in the same
 * frosted Section cards as every other Settings page.
 */
export function About() {
  const { t } = useTranslation()
  const { name, version, url, websiteUrl } = getAppInfo()
  const [versions, setVersions] = useState<AppVersions | null>(null)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | null>(null)

  // The same ping (and key) the old About dialog used.
  const ping = useQuery({
    queryKey: [queryKeys.update.serverInfo],
    queryFn: subsonic.ping.pingInfo,
    retry: 1,
  })
  // A failed refetch keeps the last answer in `data`: offline all the same.
  const server = ping.status === 'error' ? null : serverLine(ping.data)
  const serverLoading = ping.status === 'pending'

  // The engine this session plays with, as the existing check found it.
  const status = useMpvRuntime((s) => s.status)
  const engine: EngineInfo = {
    engine: status?.sessionEngine === 'mpv' ? 'mpv' : 'builtin',
    mpvVersion: status?.checked ? status.version : null,
  }
  const engineText =
    engine.engine === 'mpv'
      ? engine.mpvVersion
        ? t('about.engine.mpv', { version: engine.mpvVersion })
        : t('about.engine.mpvNoVersion')
      : t('about.engine.builtin')

  useEffect(() => {
    if (!isDesktop()) return
    window.api
      ?.appVersions?.()
      .then(setVersions)
      .catch(() => undefined)
  }, [])

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    [],
  )

  async function copyDebugInfo() {
    const text = debugInfo({
      appVersion: version,
      versions,
      engine,
      server: ping.status === 'error' ? null : ping.data,
    })
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    setCopied(true)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS)
  }

  return (
    <div className="space-y-4" data-testid="about-page">
      <Root>
        <Header>
          <HeaderTitle>{name}</HeaderTitle>
        </Header>
        <Content>
          <div className="flex items-center gap-4">
            {/* The app's real icon (build/icon.svg), the same in every theme. */}
            <RimelightLogo
              width={56}
              height={56}
              className="shrink-0"
              aria-hidden="true"
              aria-label={undefined}
              data-testid="about-icon"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-lg font-semibold leading-tight text-foreground">
                {name}
              </p>
              <p
                className="text-sm text-muted-foreground"
                data-testid="about-version"
              >
                {t('about.version')} {version}
                {versions?.test &&
                  ` – ${t('about.test', { name: versions.test })}`}
              </p>
              <p className="text-sm text-muted-foreground">
                {t('about.tagline')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              data-testid="about-github"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-4 text-[12px] font-semibold text-[#121216] hover:bg-white"
            >
              <img src={githubIcon} alt="" className="size-3.5 invert" />
              {t('about.github')}
            </a>
            <a
              href={websiteUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="about-website"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-4 text-[12px] font-semibold text-[#121216] hover:bg-white"
            >
              <Globe
                className="size-3.5"
                strokeWidth={2.25}
                aria-hidden="true"
              />
              {t('about.website')}
            </a>
            <button
              type="button"
              onClick={copyDebugInfo}
              data-testid="about-copy"
              className="glass-chip inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] text-white/80 transition-colors hover:bg-white/[0.14]"
            >
              {copied ? (
                <Check className="size-3.5" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copied ? t('about.copied') : t('about.copyDebug')}
            </button>
          </div>
        </Content>
      </Root>

      <Root>
        <Header>
          <HeaderTitle>{t('about.details')}</HeaderTitle>
        </Header>
        <Content>
          <ContentItem>
            <ContentItemTitle>{t('about.server')}</ContentItemTitle>
            <span
              className="min-w-0 text-right text-sm text-muted-foreground"
              data-testid="about-server"
            >
              {serverLoading
                ? t('generic.loading')
                : (server ?? t('about.offline'))}
            </span>
          </ContentItem>
          {LICENCE && (
            <ContentItem>
              <ContentItemTitle>{t('about.licence')}</ContentItemTitle>
              <span
                className="min-w-0 text-right text-sm text-muted-foreground"
                data-testid="about-licence"
              >
                {LICENCE}
              </span>
            </ContentItem>
          )}
          <ContentItem>
            <ContentItemTitle>{t('about.engine.label')}</ContentItemTitle>
            <span
              className="min-w-0 text-right text-sm text-muted-foreground"
              data-testid="about-engine"
            >
              {engineText}
            </span>
          </ContentItem>
        </Content>
      </Root>

      {/* 0.7.1: tucked away at the very bottom. */}
      <PerformanceInfo />
    </div>
  )
}
