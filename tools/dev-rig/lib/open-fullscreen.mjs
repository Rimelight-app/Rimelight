// The one way the scripts open the fullscreen player. Since 0.8.1 the button
// with the two arrows is gone and the cover in the bar opens it; the scripts
// also run against older versions, which still have the button (their cover
// has no test name).
export const FULLSCREEN = '[data-testid=track-cover-button], [data-testid=track-fullscreen-button]'

/** Without a pointer, as most scripts want it. */
export const openFullscreen = (win) =>
  win.evaluate((s) => document.querySelector(s).click(), FULLSCREEN)

/** With a real pointer, which then lies on the cover. */
export const clickFullscreen = (win) => win.locator(FULLSCREEN).first().click()
