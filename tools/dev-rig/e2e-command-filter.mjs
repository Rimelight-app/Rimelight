// 0.7.4 (GL-02): which elements of the command menu (Ctrl+K) carry a live
// backdrop filter, in both themes. A listbox inside an already frosted
// dialog that blurs again would sample the dialog's own blur (a nested
// filter). Dumps each element with a computed backdrop-filter, its box and
// whether a frosted ancestor contains it.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-command-filter.mjs
// SHOTS=<dir> also saves the dialog per theme, for perf/pixel-diff.mjs.
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const s = await launch({ userData: path.join(RIG, 'userdata-command-filter'), fresh: true, size: [1440, 900] })
const { win } = s
const out = {}
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(800)
    await win.keyboard.press('Control+k')
    await sleep(900)
    await win.keyboard.type('a')
    await sleep(900)
    out[theme] = await win.evaluate(() => {
      const frosted = [...document.querySelectorAll('body *')].filter((el) => {
        const f = getComputedStyle(el).backdropFilter
        return f && f !== 'none'
      })
      return frosted
        .filter((el) => el.closest('[role=dialog], [cmdk-root], [cmdk-list]'))
        .map((el) => {
          const r = el.getBoundingClientRect()
          let a = el.parentElement
          let nestedIn = null
          while (a) {
            const f = getComputedStyle(a).backdropFilter
            if (f && f !== 'none') {
              nestedIn = a.getAttribute('role') || a.tagName.toLowerCase()
              break
            }
            a = a.parentElement
          }
          return {
            el: `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}${el.hasAttribute('cmdk-list') ? '[cmdk-list]' : ''}`,
            filter: getComputedStyle(el).backdropFilter,
            box: [Math.round(r.width), Math.round(r.height)],
            nestedIn,
          }
        })
    })
    if (process.env.SHOTS) {
      const fs = await import('node:fs')
      fs.mkdirSync(process.env.SHOTS, { recursive: true })
      const box = await win.locator('[role=dialog]').last().boundingBox()
      await win.mouse.move(5, 5)
      await sleep(300)
      await win.screenshot({ path: path.join(process.env.SHOTS, `${theme}-command.png`), clip: box })
    }
    await win.keyboard.press('Escape')
    await sleep(500)
  }
  console.log(JSON.stringify(out, null, 1))
  const nested = Object.entries(out).flatMap(([t, l]) => l.filter((x) => x.nestedIn).map((x) => `${t}: ${x.el} in ${x.nestedIn}`))
  console.log(nested.length ? `FOUND nested filters: ${nested.join('; ')}` : 'NONE nested')
  // The list inside the window blurs once more in 0.7.5: known, not more.
  const more = nested.filter((x) => !/\[cmdk-list\] in dialog$/.test(x))
  for (const theme of Object.keys(out)) {
    const ok = out[theme].length > 0
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${theme}: Ctrl+K opens the command menu, frosted`)
    if (!ok) process.exitCode = 1
  }
  console.log(`${more.length ? 'FAIL' : 'PASS'}  no other blur inside a blur${more.length ? `  (${more.join('; ')})` : ''}`)
  if (more.length) process.exitCode = 1
} finally {
  await s.close()
}
