import { create } from 'zustand'

/**
 * The right-hand panel's slide (0.7.1). Opening first prepares the panel
 * where it can't be seen — its Lyrics or Queue content rendered and, in
 * Liquid Glass, its lens attached — and starts the slide (and the page's
 * narrowing with it) two frames later, so the slide's first frames don't
 * also carry that work. Until 0.7.0 all of it happened in the frame the slide
 * began, which in Liquid Glass came late and made the start jerk. Closing
 * starts at once.
 */
export const usePanelMotion = create<{ shown: boolean }>()(() => ({
  shown: false,
}))
