import { Fragment } from 'react'
import { Keyboard } from '@/app/components/command/keyboard-key'
import { useTranslation } from '@/i18n'
import { keyChoices, type Shortcut } from '@/shortcuts'

interface ShortcutsGroupProps {
  title: string
  shortcuts: Shortcut[]
}

export function ShortcutsGroup({ title, shortcuts }: ShortcutsGroupProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-3">
      <span className="font-medium block">{title}</span>
      <div className="space-y-2">
        {shortcuts.map((shortcut) => (
          <div
            key={shortcut.label}
            className="flex items-center justify-between relative text-muted-foreground"
          >
            <p className="text-sm">{t(shortcut.label)}</p>
            <div className="flex items-center gap-1">
              {keyChoices(shortcut).map((keys, i) => (
                <Fragment key={keys.join()}>
                  {i > 0 && (
                    <span className="mx-1 text-xs">{t('shortcuts.or')}</span>
                  )}
                  {keys.map((key) => (
                    <Keyboard key={key} text={key} />
                  ))}
                </Fragment>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
