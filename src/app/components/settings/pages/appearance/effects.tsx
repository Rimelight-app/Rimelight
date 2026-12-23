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
import { Switch } from '@/app/components/ui/switch'
import { useTranslation } from '@/i18n'
import { useEffectsStore } from '@/store/effects.store'

export function EffectsSettings() {
  const { t } = useTranslation()
  const { reduceEffects, setReduceEffects } = useEffectsStore()

  return (
    <Root>
      <Header>
        <HeaderTitle>{t('rimelight.effects.group')}</HeaderTitle>
        <HeaderDescription>
          {t('rimelight.effects.description')}
        </HeaderDescription>
      </Header>
      <Content>
        <ContentItem>
          <ContentItemTitle info={t('rimelight.reduceEffects.info')}>
            {t('rimelight.reduceEffects.label')}
          </ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={reduceEffects}
              onCheckedChange={setReduceEffects}
            />
          </ContentItemForm>
        </ContentItem>
      </Content>
      <ContentSeparator />
    </Root>
  )
}
