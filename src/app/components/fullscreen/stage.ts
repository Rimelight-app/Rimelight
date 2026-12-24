import { create } from 'zustand'

/**
 * Whether the page behind the fullscreen player is hidden: only once the
 * sheet has fully slid in, and shown again in the frame in which the sheet
 * starts to slide down (0.7.5). Both themes (0.8.0; Glass hid it 0.6 s after
 * the press before).
 */
export const useFullscreenStage = create<{
  behindHidden: boolean
  /** The glass pieces stop bending while the sheet moves over them or covers
   * them (their lens filters were redrawn on every frame of the slide); the
   * bending resumes once it has gone. */
  lensPaused: boolean
}>()(() => ({
  behindHidden: false,
  lensPaused: false,
}))
