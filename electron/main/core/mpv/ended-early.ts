/**
 * mpv says "end of file" in the same way when a song is over and when the
 * connection to the server broke in the middle of it. The place tells them
 * apart. Pure, no imports: tools/dev-rig/ended-early-unit.mjs.
 */

/** The last seconds: mpv's own word may lag, and tags round. */
const NEAR_THE_END_S = 3

/**
 * Whether a song ended before its end. Both lengths must say so: mpv guesses
 * the length of an MP3 without a table, and tags can be wrong. Without both
 * nothing is known, and the end counts as the end.
 */
export function endedEarly(s: {
  /** Where it was last (seconds). */
  at: number
  /** The length mpv read from the file. */
  duration: number
  /** The length the server gives for the song. */
  length: number
}): boolean {
  if (!(s.at >= 0) || !(s.duration > 0) || !(s.length > 0)) return false
  return s.at < Math.min(s.duration, s.length) - NEAR_THE_END_S
}
