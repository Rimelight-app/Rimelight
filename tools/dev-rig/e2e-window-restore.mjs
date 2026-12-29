// 0.7.4 (EL-05): the window keeps its size across restarts at a screen
// scale other than 100 %. Starts the app with --force-device-scale-factor
// (SCALE, default 1.5), sets the window to 1100×700 (fits the screen at that scale), quits, then starts it
// again RESTARTS times (default 4) and reads the size it was created with.
// 0.7.3 divided the saved (already logical) size by the scale on every
// restore, so the window shrank to its minimum.
// Uses playwright-core directly: the rig's launch() resizes the window.
//
// And the very first window (0.8.2): 1440×900, at most 90 % of the screen's
// free area, in its middle, never under 960×600; a profile of 0.8.1 keeps the
// size and the place it has. On screens of several sizes and scales (its own
// X servers).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-window-restore.mjs
// REPORT_ONLY=1 prints the sizes without failing (baseline builds).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'

const reportOnly = process.env.REPORT_ONLY === '1'
const appDir = process.env.RIMELIGHT_APP || path.resolve(import.meta.dirname, '../..')
const scale = process.env.SCALE || '1.5'
const restarts = Number(process.env.RESTARTS || 4)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-window-'))
const start = (o = {}) =>
  electron.launch({
    executablePath: path.join(appDir, 'node_modules/electron/dist/electron'),
    args: [appDir, '--no-sandbox', `--user-data-dir=${o.userData ?? userData}`, `--force-device-scale-factor=${o.scale ?? scale}`],
    env: { ...process.env, RIMELIGHT_NO_UPDATE: '1', ...(o.display ? { DISPLAY: o.display } : {}) },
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
let failed = stable ? 0 : 1

// ---------------------------------------------------------------- the first one
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'}  ${name}  (${detail})`)
  if (!ok) failed++
}
const near = (a, b, by = 3) => Math.abs(a - b) <= by
const place = (app) =>
  app.evaluate(({ BrowserWindow, screen, webContents }) => {
    const w = webContents.getAllWebContents().map((c) => BrowserWindow.fromWebContents(c)).find(Boolean)
    return { ...w.getBounds(), area: screen.getPrimaryDisplay().workArea, least: w.getMinimumSize() }
  })
const text = (b) => `${b.width}×${b.height} at ${b.x},${b.y} on ${b.area.width}×${b.area.height}`
/** Opens the app on a screen of its own, and says where its window stands. */
async function on([w, h], factor, saved) {
  const number = 170 + Math.floor(Math.random() * 400)
  const screen = spawn('Xvfb', [`:${number}`, '-screen', '0', `${w}x${h}x24`], { stdio: 'ignore' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-first-'))
  if (saved) {
    fs.mkdirSync(path.join(dir, 'store'))
    fs.writeFileSync(path.join(dir, 'store/window.json'), JSON.stringify(saved))
  }
  await new Promise((r) => setTimeout(r, 700))
  try {
    const app = await start({ userData: dir, scale: factor, display: `:${number}` })
    await app.firstWindow()
    await size(app)
    await new Promise((r) => setTimeout(r, 1500))
    const at = await place(app)
    await app.close()
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'store/window.json'), 'utf8'))
    return { ...at, kept }
  } finally {
    screen.kill()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
for (const [screen, factor, w, h] of [
  [[1920, 1080], 1, 1440, 900],
  [[2560, 1440], 1, 1440, 900],
  // The ThinkPad: 1536×864 at 125 %; 90 % of it.
  [[1920, 1080], 1.25, 1382, 778],
  [[1920, 1080], 1.5, 1152, 648],
  // Too small for 90 %: the smallest size.
  [[1024, 640], 1, 960, 600],
]) {
  const b = await on(screen, factor)
  // At 125 % not every size exists on the screen: a few pixels more or less.
  // What is saved is the wish.
  const by = factor === 1.25 ? 8 : 3
  const middle = near(b.x - b.area.x, (b.area.width - b.width) / 2, by) && near(b.y - b.area.y, (b.area.height - b.height) / 2, by)
  check(`the first window on ${screen.join('×')} at ${factor * 100} %: ${w}×${h}, in the middle`, near(b.width, w, by) && near(b.height, h, by) && middle, text(b))
  check(`its smallest size is still 960×600`, near(b.least[0], 960, 1) && near(b.least[1], 600, 1), b.least.join('×'))
  check(`it is kept from then on`, near(b.kept.width, w) && near(b.kept.height, h) && b.kept.displayBounds !== undefined, `${b.kept.width}×${b.kept.height}`)
}
// As 0.8.1 saves it, also in the corner and with the smallest size.
const full = { x: 0, y: 0, width: 1920, height: 1080 }
for (const saved of [
  { x: 0, y: 0, width: 960, height: 600, isMaximized: false, displayBounds: full },
  { x: 310, y: 95, width: 1213, height: 777, isMaximized: false, displayBounds: full },
]) {
  const b = await on([1920, 1080], 1, saved)
  check(`a profile of 0.8.1 with ${saved.width}×${saved.height} at ${saved.x},${saved.y} stays as it is`, near(b.width, saved.width, 1) && near(b.height, saved.height, 1) && near(b.x, saved.x, 1) && near(b.y, saved.y, 1), text(b))
}
console.log(`\n${failed ? `${failed} failed` : 'all passed'}`)
process.exit(failed && !reportOnly ? 1 : 0)
