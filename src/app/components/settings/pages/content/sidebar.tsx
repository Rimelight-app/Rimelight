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
import { useAppPages } from '@/store/app.store'

export function SidebarContent() {
  const { t } = useTranslation()
  const {
    hideArtistsSection,
    setHideArtistsSection,
    hideSongsSection,
    setHideSongsSection,
    hideAlbumsSection,
    setHideAlbumsSection,
    hideGenresSection,
    setHideGenresSection,
  } = useAppPages()

  return (
    <Root>
      <Header>
        <HeaderTitle>{t('settings.content.sidebar.group')}</HeaderTitle>
        <HeaderDescription>
          {t('settings.content.sidebar.description')}
        </HeaderDescription>
      </Header>
      <Content>
        <ContentItem>
          <ContentItemTitle>{t('sidebar.artists')}</ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={!hideArtistsSection}
              onCheckedChange={(val) => setHideArtistsSection(!val)}
            />
          </ContentItemForm>
        </ContentItem>
        <ContentItem>
          <ContentItemTitle>{t('sidebar.songs')}</ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={!hideSongsSection}
              onCheckedChange={(val) => setHideSongsSection(!val)}
            />
          </ContentItemForm>
        </ContentItem>
        <ContentItem>
          <ContentItemTitle>{t('sidebar.albums')}</ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={!hideAlbumsSection}
              onCheckedChange={(val) => setHideAlbumsSection(!val)}
            />
          </ContentItemForm>
        </ContentItem>
        <ContentItem>
          <ContentItemTitle>{t('sidebar.genres')}</ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={!hideGenresSection}
              onCheckedChange={(val) => setHideGenresSection(!val)}
            />
          </ContentItemForm>
        </ContentItem>
      </Content>
      <ContentSeparator />
    </Root>
  )
}
