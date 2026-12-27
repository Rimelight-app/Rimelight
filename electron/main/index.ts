/**
 * The one file Electron starts, for two programs (0.8.1): Rimelight, or, on
 * GNOME and other Wayland desktops, the mini player's helper, which only has
 * that one window. The helper must not touch the profile, the tray, mpv or
 * the single-instance lock, so nothing of the app is even loaded for it.
 */
if (process.argv.includes('--mini-helper')) await import('./core/mini/helper')
else await import('./app')

export {}
