// 0.7.4 (EL-05): the window keeps its size across restarts at a screen
// scale other than 100 %. Starts the app with --force-device-scale-factor
// (SCALE, default 1.5), sets the window to 1100×700 (fits the screen at that scale), quits, then starts it
// again RESTARTS times (default 4) and reads the size it was created with.
// 0.7.3 divided the saved (already logical) size by the scale on every
// restore, so the window shrank to its minimum.
// Uses playwright-core directly: the rig's launch() resizes the window.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-window-restore.mjs
// REPORT_ONLY=1 prints the sizes without failing (baseline builds).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'

const reportOnly = process.env.REPORT_ONLY === '1'
const appDir = process.env.RIMELIGHT_APP || path.resolve(import.meta.dirname, '../..')
const scale = process.env.SCALE || '1.5'
const restarts = Number(process.env.RESTARTS || 4)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-window-'))
const start = () =>
  electron.launch({
    executablePath: path.join(appDir, 'node_modules/electron/dist/electron'),
    args: [appDir, '--no-sandbox', `--user-data-dir=${userData}`, `--force-device-scale-factor=${scale}`],
    env: { ...process.env, RIMELIGHT_NO_UPDATE: '1' },
  })
const size = (app) =>
  app.evaluate(async ({ BrowserWindow, webContents }) => {
    for (let i = 0; i < 200; i++) {
      const w = webContents
        .getAllWebContents()
        .map((c) => BrowserWindow.fromWebContents(c))
        .find(Boolean)
      if (w) return w.getSize()
      await new Promise((r) => setTimeout(r, 50))
    }
    return null
  })
let app = await start()
await app.firstWindow()
await size(app)
await app.evaluate(({ BrowserWindow, webContents }) => {
  const w = webContents
    .getAllWebContents()
    .map((c) => BrowserWindow.fromWebContents(c))
    .find(Boolean)
  w.setSize(1100, 700)
  w.center()
})
await new Promise((r) => setTimeout(r, 600))
const first = await size(app)
await app.close()
const sizes = [first]
for (let i = 0; i < restarts; i++) {
  app = await start()
  await app.firstWindow()
  sizes.push(await size(app))
  // Long enough for the window to have settled, as when somebody uses it.
  await new Promise((r) => setTimeout(r, 1600))
  await app.close()
}
fs.rmSync(userData, { recursive: true, force: true })
// One rounding of the first size is the screen's; anything after that would
// add up from start to start.
const stable = sizes.slice(1).every(([w, h]) => Math.abs(w - first[0]) <= 5 && Math.abs(h - first[1]) <= 5 && w === sizes[1][0] && h === sizes[1][1])
console.log(`${stable ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'}  window size across ${restarts} restarts at scale ${scale}: ${sizes.map((x) => x.join('×')).join(' → ')}`)
process.exit(stable || reportOnly ? 0 : 1)
