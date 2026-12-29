import { ReactNode } from 'react'
import {
  DropdownMenuGroup,
  DropdownMenuSeparator,
} from '@/app/components/ui/dropdown-menu'

interface DownloadHandlerProps {
  children: ReactNode
  group?: boolean
}

export function DownloadOptionHandler({
  children,
  group = true,
}: DownloadHandlerProps) {
  return (
    <>
      <DropdownMenuSeparator />
      {group ? <DropdownMenuGroup>{children}</DropdownMenuGroup> : children}
    </>
  )
}
