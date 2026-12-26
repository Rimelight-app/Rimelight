import type { BrowserWindow } from 'electron'

/** This often within LOST_WITHIN_MS the page is loaded again by itself. */
export const LOST_TIMES = 3
export const LOST_WITHIN_MS = 5 * 60_000

/**
 * The page's own process ended: a crash in Chromium, or the system took its
 * memory. The window would stay there empty (until 0.7.5). Load the page
 * again: the queue and the place are saved, it is like a restart. If it keeps
 * ending, leave it.
 *
 * `before`: what still runs outside the page and nobody holds any more.
 */
export function reloadLostPage(
  window: BrowserWindow,
  { before, now = Date.now }: { before: () => unknown; now?: () => number },
) {
  let lost: number[] = []
  window.webContents.on('render-process-gone', (_, { reason }) => {
    if (reason === 'clean-exit' || window.isDestroyed()) return
    console.error(`[window] the page ended: ${reason}`)
    before()
    lost = [...lost.filter((t) => now() - t < LOST_WITHIN_MS), now()]
    // Not from inside the event: Chromium is still tidying up.
    if (lost.length <= LOST_TIMES)
      setTimeout(() => {
        if (!window.isDestroyed()) window.webContents.reload()
      }, 100)
  })
}
