/**
 * Keep the computer awake while music plays: when, and the switch that sends
 * it to the main process (powerSaveBlocker 'prevent-app-suspension': system
 * sleep only; the screen can still turn off on Windows). Pure (no imports),
 * so tools/dev-rig/keep-awake-unit.mjs checks it under plain Node.
 */

export type KeepAwakeInput = {
  /** Settings → Desktop Application → "Keep the computer awake…". */
  enabled: boolean
  /** The player store says playing. */
  playing: boolean
  /** A song, radio station or podcast episode is selected. */
  hasMedia: boolean
}

/**
 * Awake while the setting is on and something plays. Paused, stopped at the
 * end of the queue, and "Can't reach <server>" (which pauses) are all
 * "not playing".
 */
export const shouldKeepAwake = (s: KeepAwakeInput) =>
  s.enabled && s.playing && s.hasMedia

/** Off only after this long, so a song change never toggles it. */
export const KEEP_AWAKE_OFF_DELAY_MS = 2000

type Timers = {
  set: (fn: () => void, ms: number) => unknown
  clear: (id: unknown) => void
}

/**
 * Sends only changes: on at once, off after KEEP_AWAKE_OFF_DELAY_MS (and
 * not at all if it is wanted again before then). Starts as "off" (the main
 * process holds nothing when the window opens).
 */
export function createKeepAwakeSwitch(
  send: (on: boolean) => void,
  timers: Timers,
) {
  let sent = false
  let offTimer: unknown = null
  const cancelOff = () => {
    if (offTimer !== null) timers.clear(offTimer)
    offTimer = null
  }
  return {
    update(want: boolean) {
      if (want) {
        cancelOff()
        if (!sent) {
          sent = true
          send(true)
        }
        return
      }
      if (!sent || offTimer !== null) return
      offTimer = timers.set(() => {
        offTimer = null
        sent = false
        send(false)
      }, KEEP_AWAKE_OFF_DELAY_MS)
    },
    /** Releases at once (setting turned off, window going away). */
    dispose() {
      cancelOff()
      if (sent) {
        sent = false
        send(false)
      }
    },
    get on() {
      return sent
    },
  }
}
