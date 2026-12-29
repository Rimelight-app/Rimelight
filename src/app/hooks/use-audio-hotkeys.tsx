import { HotkeyCallback, Keys, useHotkeys } from 'react-hotkeys-hook'
import { usePlayerCurrentList } from '@/store/player.store'

/** A modal dialog or menu is open: the page under it can't be used. */
export const isPageOff = () =>
  document.documentElement.hasAttribute('data-page-off')

/** The same for the fullscreen player, which switches the page off itself. */
export const isPlayerOff = () =>
  document.querySelector(
    '[role=menu], [role=alertdialog], [role=dialog]:not(.cp-fullscreen-drawer)',
  ) !== null

export function usePlayerHotkeys() {
  const currentList = usePlayerCurrentList()

  const useAudioHotkeys = (keys: Keys, callback: HotkeyCallback) => {
    useHotkeys(keys, callback, {
      preventDefault: true,
      enabled: currentList.length > 0,
    })
  }

  return {
    useAudioHotkeys,
  }
}

/**
 * A key that switches something on and off: once for each press, however long
 * it is held (0.8.2).
 */
export function useToggleKey(keys: Keys, toggle: () => void, enabled = true) {
  const { useAudioHotkeys } = usePlayerHotkeys()
  useAudioHotkeys(keys, (e) => {
    if (enabled && !e.repeat) toggle()
  })
}
