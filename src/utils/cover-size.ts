/**
 * The sizes a cover is asked for (0.8.0). Up to 0.7.5 there were nine, so the
 * same picture was made by the server, loaded, stored and unpacked up to nine
 * times. One more size costs all of that again: take the next larger one.
 */
export const COVER_SIZE = {
  /** Rows, and anything else up to 50 pixels. */
  row: '100',
  /** The backgrounds and their colours. Another size gives other colours. */
  colours: '150',
  /** Cards. */
  card: '300',
  /** The top of a page, and the player bar's, which flies to fullscreen. */
  header: '400',
  /** The fullscreen player, and the large picture of a page. */
  full: '800',
} as const

export type CoverSize = (typeof COVER_SIZE)[keyof typeof COVER_SIZE]

/** For the cover at the top of a page (260 pixels at most). */
export const headerCoverSize = (): CoverSize =>
  window.devicePixelRatio > 1.5 ? COVER_SIZE.full : COVER_SIZE.header
