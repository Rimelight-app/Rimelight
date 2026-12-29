import omit from 'lodash/omit'
import {
  ArrowDownToLine,
  ArrowUpToLine,
  DownloadIcon,
  Heart,
  Info,
  ListEnd,
  ListPlus,
  ListX,
  Pencil,
  PlayIcon,
  PlusIcon,
  Radio,
  Trash,
} from 'lucide-react'
import { ContextMenuItem } from '@/app/components/ui/context-menu'
import { DropdownMenuItem } from '@/app/components/ui/dropdown-menu'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { MenuItemFactory } from './menu-item-factory'
import { SubMenuFactory } from './sub-menu-factory'

type DropdownMenuItemProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuItem | typeof ContextMenuItem
> & {
  variant?: 'dropdown' | 'context'
}

function Play({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<PlayIcon className="mr-2 h-4 w-4 fill-foreground" />}
      label={t('options.play')}
      {...props}
    />
  )
}

function PlayNext({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<ListPlus className="mr-2 h-4 w-4" />}
      label={t('options.playNext')}
      {...props}
    />
  )
}

function PlayLast({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<ListEnd className="mr-2 h-4 w-4" />}
      label={t('options.addLast')}
      {...props}
    />
  )
}

function MoveToTop({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<ArrowUpToLine className="mr-2 h-4 w-4" />}
      label={t('rimelight.playlistEdit.toTop')}
      {...props}
    />
  )
}

function MoveToEnd({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<ArrowDownToLine className="mr-2 h-4 w-4" />}
      label={t('rimelight.playlistEdit.toEnd')}
      {...props}
    />
  )
}

function Download({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<DownloadIcon className="mr-2 h-4 w-4" />}
      label={t('options.download')}
      {...props}
    />
  )
}

function EditPlaylist({
  variant = 'dropdown',
  ...props
}: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<Pencil className="mr-2 h-4 w-4" />}
      label={t('options.playlist.edit')}
      {...props}
    />
  )
}

function RemovePlaylist({
  variant = 'dropdown',
  ...props
}: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<Trash className="mr-2 h-4 w-4 fill-red-300 text-red-500" />}
      label={t('options.playlist.delete')}
      {...props}
    />
  )
}

function AddToPlaylistOption({
  variant = 'dropdown',
  children,
  ...props
}: DropdownMenuItemProps) {
  const { t } = useTranslation()
  const propsWithoutChildren = omit(props, 'children')

  return (
    <SubMenuFactory
      variant={variant}
      icon={<PlusIcon className="mr-2 h-4 w-4" />}
      label={t('options.playlist.add')}
      {...propsWithoutChildren}
    >
      {children}
    </SubMenuFactory>
  )
}

function RemoveFromPlaylist({
  variant = 'dropdown',
  ...props
}: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<Trash className="mr-2 h-4 w-4 fill-red-300 text-red-500" />}
      label={t('options.playlist.removeSong')}
      {...props}
    />
  )
}

function RemoveFromQueue({
  variant = 'dropdown',
  ...props
}: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<ListX className="mr-2 h-4 w-4" />}
      label={t('rimelight.queue.removeShort')}
      {...props}
    />
  )
}

function SongInfo({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<Info className="mr-2 h-4 w-4" />}
      label={t('options.info')}
      {...props}
    />
  )
}

function StartRadio({ variant = 'dropdown', ...props }: DropdownMenuItemProps) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={<Radio className="mr-2 h-4 w-4" />}
      label={t('rimelight.radio.start')}
      data-testid="start-radio"
      {...props}
    />
  )
}

function Like({
  variant = 'dropdown',
  liked = false,
  several = false,
  ...props
}: DropdownMenuItemProps & { liked?: boolean; several?: boolean }) {
  const { t } = useTranslation()

  return (
    <MenuItemFactory
      variant={variant}
      icon={
        <Heart
          className={cn('mr-2 h-4 w-4', liked && 'fill-red-500 text-red-500')}
        />
      }
      label={t(
        several
          ? 'options.likeAll'
          : liked
            ? 'options.removeLike'
            : 'options.like',
      )}
      {...props}
    />
  )
}

export const OptionsButtons = {
  MoveToTop,
  MoveToEnd,
  Like,
  Play,
  StartRadio,
  PlayNext,
  PlayLast,
  Download,
  AddToPlaylistOption,
  EditPlaylist,
  RemovePlaylist,
  RemoveFromPlaylist,
  RemoveFromQueue,
  SongInfo,
}
