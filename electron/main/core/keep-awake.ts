import { powerSaveBlocker } from 'electron'

/**
 * Keep the computer awake while music plays, with Chromium's
 * 'prevent-app-suspension' blocker (services/device/wake_lock/
 * power_save_blocker):
 * - Windows: PowerRequestExecutionRequired ("EXECUTION" in powercfg
 *   /requests); on traditional-sleep (S3) PCs that also counts as
 *   system-required. The display isn't kept on.
 * - Linux: org.gnome.SessionManager.Inhibit with the suspend flag (4), or
 *   org.freedesktop.PowerManagement.Inhibit where GNOME's isn't there (KDE).
 *   Chromium also suspends the screen saver for any blocker (on Wayland an
 *   idle inhibitor on the window), so there the screen may stay on while
 *   the window is shown.
 * One blocker for the app; released on quit (and by Electron on exit).
 */
let keepAwakeId: number | null = null
/** Quitting: no new blocker after it was given back. */
let released = false

export function setKeepAwake(on: boolean, quitting = false) {
  if (quitting) released = true
  if (on && released) return
  const held = keepAwakeId !== null && powerSaveBlocker.isStarted(keepAwakeId)
  if (on && !held) {
    keepAwakeId = powerSaveBlocker.start('prevent-app-suspension')
  } else if (!on && keepAwakeId !== null) {
    if (held) powerSaveBlocker.stop(keepAwakeId)
    keepAwakeId = null
  }
}

// For the automated tests (RIMELIGHT_E2E): whether the blocker is held.
if (process.env.RIMELIGHT_E2E === '1') {
  Object.assign(globalThis, {
    __rimelightKeepAwake: () =>
      keepAwakeId !== null && powerSaveBlocker.isStarted(keepAwakeId),
  })
}
