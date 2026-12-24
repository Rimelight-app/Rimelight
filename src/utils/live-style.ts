/**
 * Values that change while the app runs, for the few elements that use them
 * (0.8.0): `const set = liveStyle('.a, .b'); set('--colour', 'red')`.
 *
 * A custom property on <html> reaches these elements too, but every other one
 * inherits it as well, so the browser styles the whole page again for each
 * change: 15 to 25 ms on a slow computer, at every song and every page.
 */
export function liveStyle(selector: string) {
  let rule: CSSStyleRule | undefined
  return (name: `--${string}`, value: string | null) => {
    if (!rule) {
      const sheet = new CSSStyleSheet()
      sheet.insertRule(`${selector} {}`)
      rule = sheet.cssRules[0] as CSSStyleRule
      document.adoptedStyleSheets.push(sheet)
    }
    rule.style.setProperty(name, value)
  }
}
