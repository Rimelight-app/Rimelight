// Settings → About → Performance info (0.7.1): the link at the bottom of
// About, the panel's fields in both themes, the frame-rate overlay switch
// (off by default, off again after a restart, on with RIMELIGHT_FPS=1), the
// overlay's numbers and Reset / Copy report, and the 10-second trace
// (saved, valid Chrome JSON trace with frames in it).
// Usage (from tools/dev-rig, built app): perf/xrun.sh node e2e-perf-info.mjs
// SHOTS=<dir> saves screenshots of the panel and the overlay.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { go, launch, ND, RIG, sleep } from './perf/lib.mjs'

const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(
      `FAIL  ${name}: ${String(e.message).split('\n').slice(0, 3).join(' ')}`,
    )
    process.exitCode = 1
  }
}

const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-dl-'))
/** A saved trace must hold no server address, sign-in parameter or home
 * folder (Performance info cleans it before it is shown). */
function leaks(bytes) {
  const text = bytes.toString('latin1')
  const host = new URL(ND).host
  assert.ok(!text.includes(host), `the server address ${host} is in the trace`)
  // A cleaned value is all "x"; count the ones seen, so the check is known
  // to have looked at real requests.
  let seen = 0
  for (const m of text.matchAll(/[?&](u|t|s|p|apiKey)=([\w%.~+-]*)/g)) {
    seen++
    assert.ok(/^x*$/.test(m[2]), `${m[1]}=${m[2].slice(0, 3)}… is in the trace`)
  }
  const home = os.homedir()
  if (home.length > 4)
    assert.ok(!text.includes(home), 'the home folder is in the trace')
  console.log(
    `       no server address, sign-in parameters (${seen} seen, all cleaned) or home folder in it`,
  )
}
const userData = `${RIG}/userdata-perfinfo`
const open = async (env = {}) => {
  const s = await launch({
    userData,
    size: [1440, 900],
    env: { XDG_DOWNLOAD_DIR: downloads, ...env },
  })
  await s.app.evaluate(
    ({ app }, dir) => app.setPath('downloads', dir),
    downloads,
  )
  await s.win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  return s
}
const openAbout = async (win) => {
  await win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('about')
    st.setOpenDialog(true)
  })
  await win.waitForSelector('[data-testid="about-page"]')
  await sleep(600)
}

let s = await open()
let { win } = s

await t('overlay is off by default', async () => {
  assert.equal(await win.locator('[data-testid="perf-overlay"]').count(), 0)
})

for (const theme of ['glass', 'liquid-glass']) {
  await win.evaluate((x) => window.__cp.theme.getState().setTheme(x), theme)
  await openAbout(win)
  await t(`${theme}: the link is the last thing on About`, async () => {
    const last = await win.evaluate(() => {
      const page = document.querySelector('[data-testid="about-page"]')
      return (
        page.lastElementChild.querySelector(
          '[data-testid="perf-info-link"]',
        ) !== null
      )
    })
    assert.ok(last)
  })
  await win.locator('[data-testid="perf-info-link"]').scrollIntoViewIfNeeded()
  await win.locator('[data-testid="perf-info-link"]').click()
  await win.waitForSelector('[data-testid="perf-info-panel"]')
  await sleep(1600) // the refresh rate is measured over 1 s
  await t(`${theme}: every field shows a sensible value`, async () => {
    const v = await win.evaluate(() =>
      Object.fromEntries(
        [
          ...document.querySelectorAll(
            '[data-testid="perf-info-panel"] [data-testid^="perf-"]',
          ),
        ]
          .filter((e) => e.tagName === 'SPAN')
          .map((e) => [e.dataset.testid, e.textContent]),
      ),
    )
    console.log('      ', JSON.stringify(v))
    assert.match(v['perf-refresh'], /^\d+(\.\d+)? Hz/)
    assert.match(v['perf-display-server'], /^(Wayland|X11)$/)
    assert.ok(v['perf-gpu'] && v['perf-gpu'] !== '…')
    assert.match(
      v['perf-theme'],
      theme === 'glass' ? /^Glass$/ : /^Liquid Glass – (bending|frosted)/,
    )
    assert.match(v['perf-scale'], /^\d+ %$/)
    assert.match(v['perf-version'], /^\d+\.\d+\.\d+/)
  })
  if (SHOTS)
    await win.screenshot({ path: path.join(SHOTS, `perf-panel-${theme}.png`) })
  await t(`${theme}: the panel looks like the theme's pop-overs`, async () => {
    const cls = await win
      .locator('[data-testid="perf-info-panel"]')
      .getAttribute('class')
    if (theme === 'glass') assert.match(cls, /cp-frost/)
    else assert.match(cls, /lg-glass/)
  })
  await win.keyboard.press('Escape')
  await sleep(300)
  await win.keyboard.press('Escape')
  await sleep(500)
}

await openAbout(win)
await win.locator('[data-testid="perf-info-link"]').click()
await win.waitForSelector('[data-testid="perf-overlay-switch"]')
await t('the switch turns the overlay on', async () => {
  await win.locator('[data-testid="perf-overlay-switch"]').click()
  await win.waitForSelector('[data-testid="perf-overlay"]', { timeout: 3000 })
})
await t('the overlay shows rate, % on time, p99 and long frames', async () => {
  await sleep(2500)
  const text = await win.locator('[data-testid="perf-overlay"]').innerText()
  console.log('      ', text.replace(/\n/g, ' | '))
  assert.match(text, /\d+(\.\d+)? Hz · \d+\.\d % on time · p99 \d+\.\d ms/)
  assert.match(text, /long frames \d+/)
})
await t('Copy report puts a report on the clipboard', async () => {
  await win.locator('[data-testid="perf-overlay-copy"]').click()
  await sleep(800)
  const clip = await s.app.evaluate(({ clipboard }) => clipboard.readText())
  assert.match(clip, /Rimelight \d+\.\d+\.\d+/)
  assert.match(clip, /On time: /)
  assert.match(clip, /Long animation frames \(over 50 ms\): \d+/)
  assert.match(clip, /Electron \d+\.\d+\.\d+, Chromium \d+/)
  assert.match(clip, /Screen: 1 of \d+, reported/)
  assert.match(clip, /Reduce effects: (on|off)/)
  assert.match(clip, /Audio engine: (mpv|built-in)/)
  assert.match(clip, /median [\d.]+ ms, p95 [\d.]+ ms, p99 [\d.]+ ms, worst/)
  assert.match(clip, /refresh intervals missed/)
  // Nothing private: no server address, no home folder.
  assert.ok(!clip.includes(new URL(ND).host), 'server address in the report')
  console.log(clip.split('\n').map((l) => `       ${l}`).join('\n'))
})
await t('Reset starts the counts again', async () => {
  await win.locator('[data-testid="perf-overlay-reset"]').click()
  await win.locator('[data-testid="perf-overlay-copy"]').click()
  await sleep(800)
  const clip = await s.app.evaluate(({ clipboard }) => clipboard.readText())
  const since = Number(clip.match(/Since reset: ([\d.]+) s/)[1])
  assert.ok(since < 3, clip)
})
await t(
  'the trace button records 10 s and saves a trace with frames',
  async () => {
    // Clicking the overlay closed the panel: open it again.
    if (!(await win.locator('[data-testid="perf-trace-button"]').count())) {
      if (!(await win.locator('[data-testid="perf-info-link"]').count()))
        await openAbout(win)
      await win.locator('[data-testid="perf-info-link"]').click()
    }
    await win.locator('[data-testid="perf-trace-button"]').click()
    await sleep(1500)
    if (SHOTS)
      await win.screenshot({ path: path.join(SHOTS, 'perf-recording.png') })
    assert.match(
      await win.locator('[data-testid="perf-trace-button"]').innerText(),
      /Recording/,
    )
    // Requests to the server (covers, lists) while it records: their URLs
    // carry the address and the sign-in parameters, which must not be saved.
    await go(win, '/library/albums', 2500)
    await win.mouse.wheel(0, 1500)
    await sleep(1500)
    await win.waitForSelector('[data-testid="perf-trace-saved"]', {
      timeout: 30000,
    })
    const shown = await win
      .locator('[data-testid="perf-trace-saved"]')
      .innerText()
    const file = fs
      .readdirSync(downloads)
      .find((f) => /^rimelight-trace-.*\.(json|perfetto-trace)$/.test(f))
    assert.ok(file, 'no trace file in Downloads')
    assert.ok(shown.includes(file), 'the panel does not show the file')
    const bytes = fs.readFileSync(path.join(downloads, file))
    console.log(`       ${file}: ${Math.round(bytes.length / 1024)} KB`)
    assert.ok(bytes.length > 100_000, 'the trace is nearly empty')
    leaks(bytes)
    if (file.endsWith('.json')) {
      const trace = JSON.parse(bytes.toString('utf8'))
      const ev = trace.traceEvents ?? trace
      assert.ok(
        ev.some(
          (e) => e.name === 'BeginMainThreadFrame' || e.name === 'BeginFrame',
        ),
        'no frames in it',
      )
    } else {
      // Perfetto's binary format: event names are stored as plain strings.
      const text = bytes.toString('latin1')
      for (const name of [
        'BeginMainThreadFrame',
        'UpdateLayoutTree',
        'Paint',
        'CrRendererMain',
      ])
        assert.ok(text.includes(name), `no ${name} in it`)
    }
  },
)
if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'perf-overlay.png') })
await s.close()

s = await open()
win = s.win
await t('after a restart the overlay is off again', async () => {
  await sleep(1500)
  assert.equal(await win.locator('[data-testid="perf-overlay"]').count(), 0)
})
await s.close()

s = await open({ RIMELIGHT_FPS: '1' })
win = s.win
await t('RIMELIGHT_FPS=1 shows the overlay', async () => {
  await win.waitForSelector('[data-testid="perf-overlay"]', { timeout: 5000 })
})
await s.close()

for (const f of fs.readdirSync(downloads)) fs.rmSync(path.join(downloads, f))
s = await open({ RIMELIGHT_TRACE: '1' })
await t('RIMELIGHT_TRACE=1 records a trace from start-up', async () => {
  let file = null
  for (let i = 0; i < 40 && !file; i++) {
    await sleep(1000)
    file = fs
      .readdirSync(downloads)
      .find((f) => /^rimelight-trace-.*\.(json|perfetto-trace)$/.test(f))
  }
  assert.ok(file, 'no start-up trace saved')
  await sleep(1000)
  leaks(fs.readFileSync(path.join(downloads, file)))
})
await s.close()

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
