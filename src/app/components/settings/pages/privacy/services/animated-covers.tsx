import { zodResolver } from '@hookform/resolvers/zod'
import clsx from 'clsx'
import { useForm } from 'react-hook-form'
import { useDebouncedCallback } from 'use-debounce'
import { z } from 'zod'
import {
  ContentItem,
  ContentItemForm,
  ContentItemTitle,
  ContentSeparator,
} from '@/app/components/settings/section'
import { Input } from '@/app/components/ui/input'
import { Switch } from '@/app/components/ui/switch'
import { useTranslation } from '@/i18n'
import { useAppAnimatedCovers } from '@/store/app.store'
import { httpUrlSchema, isHttpUrl } from '@/utils/http-url'

const formSchema = z.object({
  baseUrl: httpUrlSchema.optional(),
})

type FormSchemaType = z.infer<typeof formSchema>

export function AnimatedCoversSettings() {
  const { t } = useTranslation()
  const {
    enabled,
    setEnabled,
    customUrlEnabled,
    setCustomUrlEnabled,
    baseUrl,
    setBaseUrl,
    screens,
  } = useAppAnimatedCovers()

  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      baseUrl,
    },
  })

  const debounce = useDebouncedCallback((data: Partial<FormSchemaType>) => {
    // Only an address the check accepts is kept (http: or https:).
    if (data.baseUrl !== undefined && isHttpUrl(data.baseUrl)) {
      setBaseUrl(data.baseUrl)
    }
  }, 500)

  watch((data) => {
    debounce(data)
  })

  return (
    <>
      <ContentItem>
        <ContentItemTitle
          info={t('settings.privacy.services.animatedCover.enabled.info')}
        >
          {t('settings.privacy.services.animatedCover.enabled.label')}
        </ContentItemTitle>
        <ContentItemForm>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </ContentItemForm>
      </ContentItem>

      {enabled && (
        <ContentItem>
          <ContentItemTitle
            info={t('settings.privacy.services.animatedCover.customUrl.info')}
          >
            {t('settings.privacy.services.animatedCover.customUrl.toggle')}
          </ContentItemTitle>
          <ContentItemForm>
            <Switch
              checked={customUrlEnabled}
              onCheckedChange={setCustomUrlEnabled}
            />
          </ContentItemForm>
        </ContentItem>
      )}

      {enabled && customUrlEnabled && (
        <ContentItem>
          <ContentItemTitle
            info={t(
              'settings.privacy.services.animatedCover.customUrl.example',
            )}
          >
            {t('settings.privacy.services.animatedCover.customUrl.label')}
            {errors.baseUrl?.message && (
              <span
                className="block text-destructive text-xs mt-1"
                data-testid="live-covers-url-error"
              >
                {t(errors.baseUrl.message)}
              </span>
            )}
          </ContentItemTitle>
          <ContentItemForm>
            <Input
              {...register('baseUrl')}
              className={clsx('h-8', errors.baseUrl && 'border-destructive')}
              onChange={(e) => {
                setValue('baseUrl', e.target.value, {
                  shouldValidate: true,
                })
              }}
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              autoComplete="off"
            />
          </ContentItemForm>
        </ContentItem>
      )}

      {/* Where they show: only a question while there are any. */}
      {enabled && (
        <>
          <ContentItem>
            <ContentItemTitle
              info={t(
                'settings.privacy.services.animatedCover.screens.album.info',
              )}
            >
              {t('settings.privacy.services.animatedCover.screens.album.label')}
            </ContentItemTitle>
            <ContentItemForm>
              <Switch
                checked={screens.album}
                onCheckedChange={screens.setAlbum}
              />
            </ContentItemForm>
          </ContentItem>

          <ContentItem>
            <ContentItemTitle
              info={t(
                'settings.privacy.services.animatedCover.screens.fullscreen.info',
              )}
            >
              {t(
                'settings.privacy.services.animatedCover.screens.fullscreen.label',
              )}
            </ContentItemTitle>
            <ContentItemForm>
              <Switch
                checked={screens.fullscreen}
                onCheckedChange={screens.setFullscreen}
              />
            </ContentItemForm>
          </ContentItem>

          <ContentItem>
            <ContentItemTitle
              info={t(
                'settings.privacy.services.animatedCover.screens.playerBar.info',
              )}
            >
              {t(
                'settings.privacy.services.animatedCover.screens.playerBar.label',
              )}
            </ContentItemTitle>
            <ContentItemForm>
              <Switch
                checked={screens.playerBar}
                onCheckedChange={screens.setPlayerBar}
              />
            </ContentItemForm>
          </ContentItem>
        </>
      )}
      <ContentSeparator className="!mt-3" />
    </>
  )
}
