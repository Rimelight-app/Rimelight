// Computed style of the "Continue here" pill in every theme, effects on and
// off: run on two builds and compare (0.6.9 must not change it).
// Usage (from tools/dev-rig): RIMELIGHT_APP=<build dir> perf/xrun.sh node continue-pill-style.mjs out.json
import fs from 'node:fs'
import path from 'node:path'
import { launch, repo, sleep } from './perf/lib.mjs'
const themes = [...fs.readFileSync(path.join(repo, 'src/types/themeContext.ts'), 'utf8').matchAll(/=\s*'([a-z-]+)'/g)].map((m) => m[1])
const s = await launch({ userData: '/tmp/rimelight-rig/userdata-pill', fresh: true, size: [1440, 900] })
const { win } = s
await sleep(1500)
await win.evaluate(() => window.__cp.handoff.setState({ offer: { offer: { kind: 'playing', device: 'Rimelight Android', song: { id: 'x', title: 'TORE UP', coverArt: '' }, changed: new Date().toISOString() } } }))
const out = {}
for (const th of themes)
  for (const reduce of [false, true]) {
    await win.evaluate(([x, r]) => { window.__cp.theme.getState().setTheme(x); window.__cp.effects.getState().setReduceEffects(r) }, [th, reduce])
    await sleep(250)
    out[`${th}-${reduce}`] = await win.locator('[data-testid="handoff-pill"]').evaluate((el) => {
      const c = getComputedStyle(el)
      return [c.backgroundColor, c.backdropFilter, c.borderTopColor, c.borderTopWidth, c.borderTopLeftRadius, c.color, c.boxShadow, el.getBoundingClientRect().height].join(' | ')
    })
  }
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1))
console.log('themes', themes.length)
await s.close()
