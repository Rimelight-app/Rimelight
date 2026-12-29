/**
 * Every shortcut of the app (0.8.2): its keys, the way react-hotkeys-hook
 * reads them, and its text. The code takes its keys from here and the list in
 * "Keyboard Shortcuts" is made from here, so the two can't differ.
 * tools/dev-rig/shortcuts-unit.mjs looks for keys that stand anywhere else.
 *
 * Plain data, and only TypeScript that can be left out: the check runs it with
 * Node as it is.
 */
export interface Shortcut {
  /** Several: each of them does it. */
  keys: string | string[]
  label: string
}

const playback = {
  play: { keys: 'space', label: 'shortcuts.playback.play' },
  previous: { keys: 'mod+left', label: 'shortcuts.playback.previous' },
  next: { keys: 'mod+right', label: 'shortcuts.playback.next' },
  shuffle: { keys: 'mod+s', label: 'shortcuts.playback.shuffle' },
  repeat: { keys: 'mod+r', label: 'shortcuts.playback.repeat' },
  like: { keys: 'mod+d', label: 'shortcuts.playback.like' },
  raiseVolume: { keys: 'mod+up', label: 'shortcuts.playback.raiseVolume' },
  lowerVolume: { keys: 'mod+down', label: 'shortcuts.playback.lowerVolume' },
  mute: { keys: 'mod+shift+m', label: 'shortcuts.playback.mute' },
} satisfies Record<string, Shortcut>

const navigation = {
  search: {
    keys: ['mod+k', 'mod+f', '/'],
    label: 'shortcuts.navigation.search',
  },
  queue: { keys: 'mod+j', label: 'shortcuts.navigation.queue' },
  lyrics: { keys: 'mod+l', label: 'shortcuts.navigation.lyrics' },
  fullscreen: { keys: 'mod+enter', label: 'shortcuts.navigation.fullscreen' },
  mini: { keys: 'mod+m', label: 'shortcuts.navigation.mini' },
  settings: { keys: 'mod+comma', label: 'settings.label' },
  list: { keys: 'mod+/', label: 'shortcuts.navigation.list' },
  logout: { keys: 'shift+ctrl+q', label: 'menu.serverLogout' },
} satisfies Record<string, Shortcut>

const songs = {
  selectAll: { keys: 'mod+a', label: 'shortcuts.songs.selectAll' },
  selectNone: { keys: 'esc', label: 'shortcuts.songs.selectNone' },
} satisfies Record<string, Shortcut>

/** On the row that has the keyboard (fullscreen/queue.tsx). */
const queue = {
  queueMove: { keys: ['up', 'down'], label: 'shortcuts.queue.move' },
  queuePlay: { keys: 'enter', label: 'shortcuts.queue.play' },
  queueRemove: { keys: 'delete', label: 'rimelight.queue.removeShort' },
} satisfies Record<string, Shortcut>

/** `shortcuts.like.keys`: for whoever listens to the key. */
export const shortcuts = { ...playback, ...navigation, ...songs, ...queue }

export const shortcutGroups: {
  id: string
  label: string
  shortcuts: Shortcut[]
}[] = [
  ['playback', 'shortcuts.playback.label', playback] as const,
  ['navigation', 'shortcuts.navigation.label', navigation] as const,
  ['songs', 'shortcuts.songs.label', songs] as const,
  ['queue', 'shortcuts.queue.label', queue] as const,
].map(([id, label, group]) => ({
  id,
  label,
  shortcuts: Object.values(group),
}))

const NAMES: Record<string, string> = {
  mod: 'Ctrl',
  esc: 'Esc',
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  comma: ',',
}

/** One way to press it, as it stands on the keys: ["Ctrl", "Shift", "M"]. */
export const keyNames = (keys: string) =>
  keys
    .split('+')
    .map((key) => NAMES[key] ?? key[0].toUpperCase() + key.slice(1))

/** All ways to press it. */
export const keyChoices = ({ keys }: Shortcut) => [keys].flat().map(keyNames)

/** Is it this key, without another one held? For a row's own keys. */
export const isKey = (event: { key: string }, { keys }: Shortcut) =>
  [keys].flat().includes(event.key.toLowerCase())
