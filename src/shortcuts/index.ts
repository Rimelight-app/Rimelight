import { IShortcut } from '@/types/shortcuts'

const CTRL = 'Ctrl'

export const shortcutDialogKeys = [CTRL, '/']
export const logoutKeys = ['Shift', CTRL, 'Q']

export function stringifyShortcut(keys: string[]) {
  return keys.join('+')
}

const playbackShortcuts: IShortcut[] = [
  {
    label: 'shortcuts.playback.play',
    shortcuts: ['Space'],
  },
  {
    label: 'shortcuts.playback.shuffle',
    shortcuts: [CTRL, 'S'],
  },
  {
    label: 'shortcuts.playback.repeat',
    shortcuts: [CTRL, 'R'],
  },
  {
    label: 'shortcuts.playback.previous',
    shortcuts: [CTRL, '←'],
  },
  {
    label: 'shortcuts.playback.next',
    shortcuts: [CTRL, '→'],
  },
  {
    label: 'shortcuts.playback.raiseVolume',
    shortcuts: [CTRL, '↑'],
  },
  {
    label: 'shortcuts.playback.lowerVolume',
    shortcuts: [CTRL, '↓'],
  },
]

const navigationShortcuts: IShortcut[] = [
  {
    label: 'shortcuts.navigation.fullscreen',
    shortcuts: [CTRL, 'Enter'],
  },
  {
    label: 'shortcuts.navigation.mini',
    shortcuts: [CTRL, 'M'],
  },
  {
    label: 'settings.label',
    shortcuts: [CTRL, ','],
  },
]

export const allShortcuts = [
  {
    id: 'playback',
    label: 'shortcuts.playback.label',
    shortcuts: playbackShortcuts,
  },
  {
    id: 'navigation',
    label: 'shortcuts.navigation.label',
    shortcuts: navigationShortcuts,
  },
]
