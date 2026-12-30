import { Slot } from '@radix-ui/react-slot'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useImperativeHandle,
  useMemo,
  useRef,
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

/** The list and the menu as they are now, past the parts between. */
const List = createContext<ReactNode>(null)
const Build = createContext<(() => ReactNode) | undefined>(undefined)

/**
 * The right-click menu, one for the whole table: `build` makes it for the row
 * that was clicked, when it opens. Without `build` there is none.
 *
 * The list in it is drawn anew at every few rows of a scroll. The menu's own
 * parts around it stay as they are then (0.8.2).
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
  const now = useRef({ onOpen, onClosed })
  now.current = { onOpen, onClosed }
  const has = Boolean(build)
  const menu = useMemo(
    () => (
      <ContextMenu
        modal={false}
        onOpenChange={(open) => now.current.onOpen?.(open)}
      >
        <ContextMenuTrigger asChild disabled={!has}>
          <Inside />
        </ContextMenuTrigger>
        {has && (
          <ContextMenuContent
            className="min-w-56"
            onCloseAutoFocus={(e) => now.current.onClosed?.(e)}
          >
            <Built />
          </ContextMenuContent>
        )}
      </ContextMenu>
    ),
    [has],
  )
  return (
    <List.Provider value={children}>
      <Build.Provider value={build}>{menu}</Build.Provider>
    </List.Provider>
  )
}

/** What a right click has to be on: the list. */
const Inside = (trigger: ComponentProps<typeof Slot>) => (
  <Slot {...trigger}>{useContext(List)}</Slot>
)

/** Drawn only while the menu is open. */
const Built = () => useContext(Build)?.() ?? null
