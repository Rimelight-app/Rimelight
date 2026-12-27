import { useEffect, useState } from 'react'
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
import { Button } from '@/app/components/ui/button'
import { Switch } from '@/app/components/ui/switch'
import { useTranslation } from '@/i18n'
import { useMiniOpen } from '@/service/mini-player'
import {
  setMiniSettings,
  useMiniSettings,
} from '@/store/rimelight-settings.store'
import type { MiniAbilities } from '../../../../../../electron/preload/mini-types'

/** Settings → Desktop → Mini player (0.8.1). */
export function MiniPlayerSettings() {
  const { t } = useTranslation()
  const settings = useMiniSettings()
  const [can, setCan] = useState<MiniAbilities | null>(null)
  const open = useMiniOpen()

  // Asked again when it opens: only then a desktop shows what it allows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    let off = false
    window.api?.mini.abilities().then((v) => {
      if (!off) setCan(v)
    })
    return () => {
      off = true
    }
  }, [open])
  if (!can) return null

  const rows = [
    'keepOnTop',
    'minimizeMain',
    'lyrics',
    'nextSongs',
    'wheelVolume',
    ...(can.snap ? (['snap'] as const) : []),
    ...(can.workspaces ? (['allWorkspaces'] as const) : []),
  ] as const

  return (
    <Root>
      <Header>
        <HeaderTitle>{t('rimelight.mini.settings.group')}</HeaderTitle>
        <HeaderDescription>
          {t('rimelight.mini.settings.description')}
        </HeaderDescription>
      </Header>
      <Content>
        {rows.map((name) => {
          const cannot = name === 'keepOnTop' && !can.onTop
          return (
            <ContentItem key={name}>
              <ContentItemTitle
                info={t(
                  `rimelight.mini.settings.${name}.${cannot ? 'unavailable' : 'info'}`,
                )}
              >
                {t(`rimelight.mini.settings.${name}.label`)}
              </ContentItemTitle>
              <ContentItemForm>
                <Switch
                  checked={settings[name] && !cannot}
                  disabled={cannot}
                  onCheckedChange={(v) => setMiniSettings({ [name]: v })}
                  data-testid={`mini-${name}-switch`}
                />
              </ContentItemForm>
            </ContentItem>
          )
        })}
        <ContentItem>
          <ContentItemTitle info={t('rimelight.mini.settings.place.info')}>
            {t('rimelight.mini.settings.place.label')}
          </ContentItemTitle>
          <ContentItemForm>
            <Button
              variant="outline"
              size="sm"
              aria-label={`${t('rimelight.mini.settings.place.label')}: ${t('rimelight.mini.settings.place.reset')}`}
              onClick={() => window.api?.mini.reset()}
              data-testid="mini-reset"
            >
              {t('rimelight.mini.settings.place.reset')}
            </Button>
          </ContentItemForm>
        </ContentItem>
      </Content>
      <ContentSeparator />
    </Root>
  )
}
