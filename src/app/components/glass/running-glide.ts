/**
 * The page's glide beside the panel (page-glide.ts). A file of its own: the
 * panel waits for its end, and the glide follows the panel.
 */
export const glide: { all: Animation[]; part: number } = { all: [], part: 1 }

/** What is still on its way. */
export const runningGlide = () =>
  glide.all.filter((a) => a.playState !== 'finished')
