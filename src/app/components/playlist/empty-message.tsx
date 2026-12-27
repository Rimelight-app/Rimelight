import { useTranslation } from '@/i18n'

export function NoPlaylistsMessage() {
  const { t } = useTranslation()

  return (
    <div className="w-full flex justify-center items-center py-2 px-4 text-sm rounded bg-accent">
      <span>{t('options.playlist.notFound')}</span>
    </div>
  )
}
