import { ReactNode } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@/app/components/ui/context-menu'

interface ProviderProps {
  children: ReactNode
  /**
   * The menu, or a function that makes it (0.7.1: tables build a row's
   * menu only when it opens, not on every render of every row).
   */
  options?: ReactNode | (() => ReactNode)
  onOpenChange?: (open: boolean) => void
}

/** Renders a lazily built menu: only mounted while the menu is open. */
function LazyOptions({ build }: { build: () => ReactNode }) {
  return <>{build()}</>
}

export function ContextMenuProvider({
  children,
  options,
  onOpenChange,
}: ProviderProps) {
  const hasOptions = options !== undefined

  return (
    <ContextMenu modal={false} onOpenChange={onOpenChange}>
      <ContextMenuTrigger asChild disabled={!hasOptions}>
        {children}
      </ContextMenuTrigger>
      {hasOptions && (
        <ContextMenuContent className="min-w-56">
          {typeof options === 'function' ? (
            <LazyOptions build={options} />
          ) : (
            options
          )}
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}
