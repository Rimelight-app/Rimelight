import clsx from 'clsx'
import {
  Cog,
  ListMusic,
  MonitorSmartphone,
  PlusIcon,
  Radio,
  Shuffle,
  SquareArrowOutUpRight,
} from 'lucide-react'
import { ReactNode } from 'react'

type Variant =
  | 'GotoPage'
  | 'Playlists'
  | 'CreatePlaylist'
  | 'ServerManagement'
  | 'ShuffleLibrary'
  | 'ContinueFrom'
  | 'StartRadio'

type CommandItemProps = {
  children: ReactNode
  variant: Variant
}

const icons = {
  GotoPage: {
    className: '',
    icon: <SquareArrowOutUpRight />,
  },
  Playlists: {
    className: '',
    icon: <ListMusic />,
  },
  CreatePlaylist: {
    className: '',
    icon: <PlusIcon />,
  },
  ServerManagement: {
    className: '',
    icon: <Cog />,
  },
  ShuffleLibrary: {
    className: '',
    icon: <Shuffle />,
  },
  ContinueFrom: {
    className: '',
    icon: <MonitorSmartphone />,
  },
  StartRadio: {
    className: '',
    icon: <Radio />,
  },
}

export function CustomCommandItem({ children, variant }: CommandItemProps) {
  const { className, icon } = icons[variant as keyof typeof icons]

  return (
    <div className="flex gap-3 items-center">
      <div
        className={clsx(
          'flex size-7 items-center justify-center rounded-[9px] bg-white/[0.08] text-white/80 ring-1 ring-white/10 [&_svg]:size-4',
          className,
        )}
      >
        {icon}
      </div>
      {children}
    </div>
  )
}
