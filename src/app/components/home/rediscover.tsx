import { useGetRediscover } from '@/app/hooks/use-home'
import { useTranslation } from '@/i18n'
import PreviewList from './preview-list'

/**
 * Albums that were liked and not heard for months (0.8.2). Many libraries have
 * none yet, so no empty place is kept for it.
 */
export function Rediscover() {
  const { t } = useTranslation()
  const { data } = useGetRediscover()

  if (!data?.length) return null

  return <PreviewList title={t('home.rediscover')} list={data} />
}
