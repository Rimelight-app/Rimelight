/**
 * Settings, with all its pages a sixth of the app's code: loaded when it is
 * opened for the first time, not at every start (0.8.1). Asked for already
 * when the pointer comes to its button, so nobody waits for it.
 */
export const loadSettings = () => import('./dialog')
