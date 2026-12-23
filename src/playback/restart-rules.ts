/**
 * mpv that stops by itself is started again, at the same place in the song,
 * but only so often: 3 times in 5 minutes. After that something is wrong that
 * another start won't mend (tools/dev-rig/queue-rules-unit.mjs).
 */
export const MAX_RESTARTS = 3
export const RESTART_WINDOW_MS = 5 * 60_000

export const mayRestart = (restarts: number[], now: number) =>
  restarts.filter((at) => now - at < RESTART_WINDOW_MS).length < MAX_RESTARTS
