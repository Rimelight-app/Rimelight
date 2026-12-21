// 0.7.4 (EL-01): Performance info names the display server Electron actually
// uses. Electron 38 removed ELECTRON_OZONE_PLATFORM_HINT, so a stale
// ELECTRON_OZONE_PLATFORM_HINT=wayland (with WAYLAND_DISPLAY set) leaves the
// window on X11; 0.7.3 read the variable (source-confirmed). Under Xvfb
// Electron sets its own --ozone-platform switch, which wins in both builds,
// so this guards the outcome rather than reproducing the old report. Also: the report says
// whether the screen is an estimate, and GPU compositing is a real value or
// "unknown", never undefined.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-perf-display.mjs
// REPORT_ONLY=1 prints the results without failing (baseline builds).
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}

process.env.ELECTRON_OZONE_PLATFORM_HINT = 'wayland'
process.env.WAYLAND_DISPLAY = 'wayland-stale-test'
process.env.XDG_SESSION_TYPE = 'x11'
const s = await launch({
  userData: path.join(RIG, 'userdata-perf-display'),
  fresh: true,
  size: [1280, 800],
})
try {
  await sleep(1500)
  const info = await s.win.evaluate(() => window.api.perf.systemInfo())
  check('stale ELECTRON_OZONE_PLATFORM_HINT is ignored (X11 reported)', info.displayServer === 'x11', `reported ${info.displayServer}`)
  check('the report says whether the screen is estimated', typeof info.displayEstimated === 'boolean', String(info.displayEstimated))
  check('GPU compositing is a value or "unknown"', typeof info.gpuCompositing === 'string' && info.gpuCompositing.length > 0, info.gpuCompositing)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
