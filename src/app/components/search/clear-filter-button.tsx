import { FilterX } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useTranslation } from '@/i18n'

export function ClearFilterButton() {
  const { t } = useTranslation()
  const [, setSearchParams] = useSearchParams()

  function handleClearFilter() {
    setSearchParams(new URLSearchParams())
  }

  return (
    <SimpleTooltip text={t('songs.list.filter.clear')} side="left">
      <Button
        variant="outline"
        size="icon"
        className="w-9 h-9"
        onClick={handleClearFilter}
        aria-label={t('songs.list.filter.clear')}
      >
        <FilterX className="w-4 h-4 text-muted-foreground" />
      </Button>
    </SimpleTooltip>
  )
}
