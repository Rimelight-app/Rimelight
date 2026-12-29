import {
  type ReactNode,
  type RefObject,
  useImperativeHandle,
  useState,
} from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@/app/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/app/components/ui/dropdown-menu'
import { StandIn } from './stand-in'

export interface MoreMenu {
  /** Opens it at a row's own button. */
  open: (button: HTMLElement, place: number) => void
}

/** The menu behind the three dots, one for the whole table. */
export function RowMoreMenu({
  menu,
  onClosed,
  children,
}: {
  menu: RefObject<MoreMenu | null>
  /** It has closed and would give the keyboard back to the button. */
  onClosed?: (event: Event) => void
  children: (place: number) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<{ button: HTMLElement; place: number } | null>(
    null,
  )
  useImperativeHandle(
    menu,
    () => ({
      open: (button, place) => {
        setAt({ button, place })
        setOpen(true)
      },
    }),
    [],
  )
  if (!at) return null
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <StandIn el={at.button} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onClick={(e) => e.stopPropagation()}
        onCloseAutoFocus={onClosed}
      >
        {children(at.place)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The right-click menu, one for the whole table: `build` makes it for the row
 * that was clicked, when it opens. Without `build` there is none.
 */
export function RowContextMenu({
  build,
  onOpen,
  onClosed,
  children,
}: {
  build?: () => ReactNode
  /** It opens, or closes. */
  onOpen?: (open: boolean) => void
  /** It has closed and would give the keyboard back to where it was. */
  onClosed?: (event: Event) => void
  children: ReactNode
}) {
  return (
    <ContextMenu modal={false} onOpenChange={onOpen}>
      <ContextMenuTrigger asChild disabled={!build}>
        {children}
      </ContextMenuTrigger>
      {build && (
        <ContextMenuContent className="min-w-56" onCloseAutoFocus={onClosed}>
          <Built build={build} />
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}

/** Drawn only while the menu is open. */
const Built = ({ build }: { build: () => ReactNode }) => build()
