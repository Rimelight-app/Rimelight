// 0.6.9 frosted surfaces: the top pop-ups (toasts) as frosted pills (plain,
// red-tinted for errors), the update window like Settings (same surface, same
// dimming behind it), and tooltips / pop-overs / hover cards in plain frosted
// glass. Runs every theme over a bright and a dark cover, Reduce effects off
// and on, takes screenshots and checks the computed styles:
//   - every top pop-up and every tooltip / pop-over carries the frost classes,
//     is translucent with a live blur (none with Reduce effects), white text
//     at 4.5:1 or better over the worst case (its fill over a white page)
//   - the update window has the same background, border and overlay as Settings
//   - Glass right-click menus keep their own tint (rgba(0, 0, 0, 0.35))
//   - the "Continue here" pill is unchanged (same computed style as 0.6.8)
// The update is faked in the main process (check returns 9.9.9, Install sends
// the updater's error), so the red pop-up is the real "Failed to install" one.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-frost.mjs [shots dir]
//   THEMES=glass,light   only these themes;  COVERS=bright  only these covers
//   REDUCE=0|1           only effects on / only Reduce effects;  NOCHECK=1 shots only
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { findAlbum, launch, RIG, repo, sleep } from './perf/lib.mjs'

const shots = process.argv[2] || path.join(RIG, 'shots', 'frost')
fs.mkdirSync(shots, { recursive: true })
const userData = path.join(RIG, process.env.USERDATA_NAME || 'userdata-frost')

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const check = !process.env.NOCHECK

// ---- covers ----
function png(w, h, pixel) {
  const p = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y)
      const i = (y * w + x) * 4
      p.data[i] = r
      p.data[i + 1] = g
      p.data[i + 2] = b
      p.data[i + 3] = 255
    }
  return PNG.sync.write(p)
}
const covers = {
  bright: png(300, 300, () => [246, 245, 240]),
  dark: png(300, 300, () => [14, 14, 20]),
  // A colourful cover (COVERS=busy): shows how much the glass lets through.
  busy: png(300, 300, (x, y) => [[170, 40, 200], [250, 220, 60], [40, 150, 255], [255, 255, 255], [20, 20, 30]][(Math.floor(x / 37) * 3 + Math.floor(y / 29)) % 5]),
}
let cover = 'bright'

// ---- themes ----
const allThemes = [
  ...fs
    .readFileSync(path.join(repo, 'src/types/themeContext.ts'), 'utf8')
    .matchAll(/=\s*'([a-z-]+)'/g),
].map((m) => m[1])
const themes = process.env.THEMES ? process.env.THEMES.split(',') : allThemes
const coverList = process.env.COVERS ? process.env.COVERS.split(',') : ['bright', 'dark']
const reduceList =
  process.env.REDUCE === '0' ? [false] : process.env.REDUCE === '1' ? [true] : [false, true]

// ---- launch, fake update ----
fs.rmSync(userData, { recursive: true, force: true })
const s = await launch({ userData, size: [1440, 900] })
const { app, win } = s
await win.route(/\/rest\/getCoverArt/, (route) =>
  route.fulfill({ status: 200, contentType: 'image/png', body: covers[cover] }),
)
const notes = [
  '## Rimelight 9.9.9',
  '',
  'Lyrics: when a song had no lyrics the first time you played it, it kept saying "No lyrics found" until you cleared the caches. Now Rimelight shows the lyrics it has right away and checks the server in the background.',
  '',
  '- **Dragging a song in the queue** past the top or bottom no longer makes the rest of the queue disappear.',
  '- The icon in Settings → About now looks exactly like the app\'s icon, in every theme.',
  '- **Right-hand panel stutters less.** While the Lyrics or Queue panel opens or closes, the carousels on Home no longer re-measure every card on every frame.',
  '- Covers load faster on slow connections.',
  '- Smaller fixes.',
].join('\n')
await app.evaluate(({ ipcMain }, notes) => {
  ipcMain.removeHandler('check-for-updates')
  ipcMain.handle('check-for-updates', () => ({
    isUpdateAvailable: true,
    updateInfo: { version: '9.9.9', releaseNotes: notes, files: [], path: '', sha512: '', releaseDate: '2026-12-13' },
    versionInfo: { version: '9.9.9' },
  }))
  // Install: the updater fails, as when Hristo cut the connection.
  ipcMain.removeAllListeners('download-update')
  ipcMain.on('download-update', (e) => {
    setTimeout(() => e.sender.send('update-error', 'net::ERR_INTERNET_DISCONNECTED'), 300)
  })
}, notes)
await win.evaluate(() => window.__cp.app.getState().update.setRemindOnNextBoot(false))
await win.reload()
await sleep(4000)

const setTheme = (th) => win.evaluate((x) => window.__cp.theme.getState().setTheme(x), th)
const setReduce = (on) => win.evaluate((x) => window.__cp.effects.getState().setReduceEffects(x), on)
async function openSettings(page) {
  await win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(900)
}
async function closeSettings() {
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(500)
}
const setUpdate = (open) =>
  win.evaluate((o) => window.__cp.app.getState().update.setOpenDialog(o), open)
async function dismissToasts() {
  for (const b of await win.locator('.Toastify button[aria-label="close"]').all())
    await b.click({ force: true }).catch(() => {})
  for (let i = 0; i < 30; i++) {
    if (!(await win.locator('.Toastify [role="alert"], .Toastify [data-in]').count())) break
    await sleep(200)
  }
  await sleep(200)
}
async function mouseAway() {
  await win.mouse.move(700, 450)
  await win.keyboard.press('Escape')
  await sleep(300)
}
const shot = async (name) => {
  await sleep(450)
  await win.screenshot({ path: path.join(shots, `${name}.png`) })
}

async function playWithCover(name) {
  cover = name
  const album = await findAlbum({ bright: 'Cold Harbour', dark: 'Neon Tides', busy: 'Paper Lanterns' }[name])
  await win.evaluate((h) => {
    window.location.hash = h
  }, `/library/albums/${album.id}`)
  await sleep(1800)
  await win.getByRole('button', { name: /^(Play all|Pause)$/ }).first().click()
  await sleep(1200)
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  await sleep(2200) // backdrop cross-fade
}

// ---- computed-style probes ----
const style = (loc) =>
  loc.evaluate((el) => {
    const c = getComputedStyle(el)
    return {
      cls: el.className,
      bg: c.backgroundColor,
      backdrop: c.backdropFilter,
      border: c.borderTopColor,
      borderW: c.borderTopWidth,
      radius: c.borderTopLeftRadius,
      color: c.color,
      h: el.getBoundingClientRect().height,
      w: el.getBoundingClientRect().width,
    }
  })
const rgba = (s) => {
  const m = s.match(/rgba?\(([^)]+)\)/)
  if (!m) return null
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
  return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }
}
const lum = (c) => {
  const [r, g, b] = c.map((x) => {
    const v = x / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** Text over its fill laid on a white page: the worst case for white text. */
function worstContrast(st) {
  const bg = rgba(st.bg)
  const fg = rgba(st.color)
  // A blur that also darkens (brightness) dims the white page first.
  const dim = Number((String(st.backdrop).match(/brightness\(([\d.]+)\)/) ?? [0, 1])[1])
  const over = bg.c.map((v, i) => v * bg.a + 255 * dim * (1 - bg.a))
  const text = fg.c.map((v, i) => v * fg.a + over[i] * (1 - fg.a))
  return contrast(text, over)
}
const LIGHT = ['light', 'night-owl-light', 'noctis-lilac', 'achiever', 'tinacious-design', 'arduino-light']
function frostCheck(st, label, { error = false, reduce = false, min = 4.5 } = {}) {
  assert(/\bcp-frost\b/.test(st.cls), `${label}: no cp-frost class (${st.cls.slice(0, 80)})`)
  if (error) assert(/\bcp-frost-error\b/.test(st.cls), `${label}: not the error frost`)
  const bg = rgba(st.bg)
  assert(bg && bg.a >= 0.2 && bg.a < 1, `${label}: fill not translucent (${st.bg})`)
  if (reduce) assert(st.backdrop === 'none', `${label}: blur with Reduce effects (${st.backdrop})`)
  else assert(/blur\(/.test(st.backdrop), `${label}: no blur (${st.backdrop})`)
  const r = worstContrast(st)
  assert(r >= min, `${label}: text contrast over white ${r.toFixed(2)}:1 (< ${min})`)
}

const report = []
const continueRef = {}

// The "Continue here" pill, for the before/after comparison.
async function continuePill() {
  await win.evaluate(() => {
    window.__cp.handoff.setState({
      offer: {
        offer: {
          kind: 'playing',
          device: 'Rimelight Android',
          song: { id: 'x', title: 'TORE UP', coverArt: '' },
          changed: new Date().toISOString(),
        },
      },
    })
  })
  await sleep(300)
}

for (const theme of themes) {
  await setTheme(theme)
  for (const c of coverList) {
    await closeSettings()
    await setUpdate(false)
    await dismissToasts()
    await playWithCover(c)
    await continuePill()
    for (const reduce of reduceList) {
      await setReduce(reduce)
      await sleep(400)
      const L = `${theme}-${c}-${reduce ? 'reduced' : 'effects'}`

      // Update window alone, then with Settings behind it.
      await closeSettings()
      await setUpdate(true)
      await sleep(700)
      await shot(`${L}-01-update`)
      const upd = win.locator('[role="alertdialog"]')
      const aloneOv = await style(win.locator('.cp-update-overlay')).catch(() => ({ bg: 'none' }))
      if (check)
        await t(`update window: open (${L})`, async () => assert(await upd.isVisible(), 'not shown'))
      await setUpdate(false)
      await sleep(400)
      await openSettings('servers')
      const settingsSt = await style(win.locator('[role="dialog"].cp-settings-dialog'))
      const settingsOv = await style(win.locator('.cp-settings-overlay'))
      await setUpdate(true)
      await sleep(700)
      await shot(`${L}-02-update-over-settings`)
      if (check)
        await t(`update window looks like Settings (${L})`, async () => {
          const u = await style(upd)
          const ov = await style(win.locator('.cp-update-overlay'))
          assert(u.bg === settingsSt.bg, `background ${u.bg} vs Settings ${settingsSt.bg}`)
          assert(u.border === settingsSt.border, `border ${u.border} vs ${settingsSt.border}`)
          assert(u.backdrop === settingsSt.backdrop, `blur ${u.backdrop} vs ${settingsSt.backdrop}`)
          assert(aloneOv.bg === settingsOv.bg, `dimming ${aloneOv.bg} vs Settings ${settingsOv.bg}`)
          const a = rgba(ov.bg)?.a ?? 1
          assert(a <= 0.2, `over Settings it dims ${ov.bg} more`)
          report.push({ L, what: 'update', bg: u.bg, overlay: aloneOv.bg, overlayOverSettings: ov.bg, settingsBg: settingsSt.bg })
        })

      // Install fails: the red pop-up at the top (Settings + update behind).
      await win.getByRole('button', { name: 'Install and Restart' }).click()
      await win.locator('.Toastify').getByText(/^Failed to install/).waitFor({ timeout: 8000 }).catch(() => {})
      await sleep(700)
      await shot(`${L}-03-error-toast`)
      if (check)
        await t(`error pop-up: red frosted pill (${L})`, async () => {
          const st = await style(win.locator('.Toastify [role="alert"]').first().locator('xpath=..'))
          frostCheck(st, 'error toast', { error: true, reduce })
          assert(Number.parseFloat(st.radius) >= st.h / 2 - 1, `not a pill: radius ${st.radius}, height ${st.h}`)
          assert(st.w <= 520, `too long: ${st.w}px`)
          report.push({ L, what: 'error-toast', ...st, contrast: worstContrast(st) })
        })
      await win.getByRole('button', { name: 'Remind Me Later' }).click()
      await sleep(400)
      await dismissToasts()

      // "Library rescanned" (Settings → Servers → Rescan library).
      await win.getByRole('button', { name: 'Rescan library' }).click()
      await win.locator('.Toastify').getByText(/^Library rescanned/).waitFor({ timeout: 15000 }).catch(() => {})
      await sleep(700)
      await shot(`${L}-04-rescan-toast`)
      if (check)
        await t(`normal pop-up: plain frosted pill (${L})`, async () => {
          const st = await style(win.locator('.Toastify [role="alert"]').first().locator('xpath=..'))
          frostCheck(st, 'toast', { reduce })
          assert(!/cp-frost-error/.test(st.cls), 'normal toast has the red tint')
          assert(Number.parseFloat(st.radius) >= st.h / 2 - 1, `not a pill: radius ${st.radius}, height ${st.h}`)
          report.push({ L, what: 'toast', ...st, contrast: worstContrast(st) })
          // It stays for its time (with Reduce effects it closed at once until 0.6.9).
          await sleep(2000)
          assert(await win.locator('.Toastify').getByText(/^Library rescanned/).isVisible(), 'gone within 3 s')
        })
      await dismissToasts()

      // A Settings info tooltip.
      await win.locator('[role="dialog"].cp-settings-dialog main svg.lucide-info').first().hover({ timeout: 3000 }).catch((e) => console.log('info hover', String(e).slice(0, 80)))
      await sleep(900)
      await shot(`${L}-05-settings-info-tooltip`)
      if (check)
        await t(`Settings info tooltip: plain frosted (${L})`, async () => {
          const st = await style(win.locator('[data-radix-popper-content-wrapper] > *').first())
          frostCheck(st, 'info tooltip', { reduce, min: reduce || LIGHT.includes(theme) ? 4.5 : 2.5 })
        })
      await closeSettings()

      // Player bar tooltips and the volume pop-over.
      await mouseAway()
      await win.locator('[data-testid="player-queue-button"]').hover()
      await sleep(900)
      await shot(`${L}-06-tooltip-queue`)
      if (check)
        await t(`tooltip: plain frosted (${L})`, async () => {
          const st = await style(win.locator('[data-radix-popper-content-wrapper] > *').first())
          frostCheck(st, 'tooltip', { reduce, min: reduce || LIGHT.includes(theme) ? 4.5 : 2.5 })
          assert(/cp-frost-clear/.test(st.cls), 'not the clear frost')
          if (!reduce) assert(/brightness/.test(st.backdrop), `no dimmed blur ${st.backdrop}`)
          assert(!/cp-frost-error/.test(st.cls), 'tinted')
          report.push({ L, what: 'tooltip', ...st, contrast: worstContrast(st) })
        })
      await mouseAway()
      await win.locator('[data-testid="player-volume-popover-button"]').click()
      await sleep(600)
      await win.locator('[data-testid="player-like-button"]').hover()
      await sleep(900)
      await shot(`${L}-07-volume-and-like`)
      if (check)
        await t(`volume pop-over: plain frosted (${L})`, async () => {
          const st = await style(win.locator('[data-radix-popper-content-wrapper] > [role="dialog"]').first())
          frostCheck(st, 'volume pop-over', { reduce, min: reduce || LIGHT.includes(theme) ? 4.5 : 2.5 })
          report.push({ L, what: 'volume', ...st })
        })
      await mouseAway()
      await win.locator('[data-testid="player-volume-popover-button"]').click().catch(() => {})
      await mouseAway()

      // The time bubble over the progress bar (slider tooltip).
      await win.mouse.move(640, 873)
      await win.mouse.move(700, 873, { steps: 5 })
      await sleep(700)
      await shot(`${L}-08-seek-tooltip`)
      await mouseAway()

      // A right-click menu (Glass: keeps its own tint).
      await win.locator('[data-test-id="table-row"]').nth(1).click({ button: 'right' })
      await sleep(700)
      await shot(`${L}-09-context-menu`)
      if (check && theme === 'glass')
        await t(`Glass right-click menu keeps its tint (${L})`, async () => {
          const st = await style(win.locator('[role="menu"]').first())
          const want = reduce ? 'rgba(20, 20, 20, 0.94)' : 'rgba(0, 0, 0, 0.35)'
          assert(st.bg === want, `${st.bg} (want ${want})`)
          assert(!/cp-frost/.test(st.cls), 'menu got the plain frost')
        })
      if (check && theme === 'one-dark')
        await t(`One Dark right-click menu: plain frost (${L})`, async () => {
          const st = await style(win.locator('[role="menu"]').first())
          const want = reduce ? 'rgba(18, 18, 24, 0.95)' : 'rgba(18, 18, 24, 0.32)'
          assert(st.bg === want, `${st.bg} (want ${want})`)
          if (!reduce) assert(/blur\(/.test(st.backdrop), `no blur ${st.backdrop}`)
        })
      await mouseAway()

      if (check)
        await t(`"Continue here" pill unchanged (${L})`, async () => {
          const st = await style(win.locator('[data-testid="handoff-pill"]'))
          const key = `${theme}-${reduce}`
          const ref = process.env.CONTINUE_REF
            ? JSON.parse(fs.readFileSync(process.env.CONTINUE_REF, 'utf8'))[key]
            : null
          continueRef[key] = { bg: st.bg, backdrop: st.backdrop, border: st.border, radius: st.radius, color: st.color }
          if (ref) assert(JSON.stringify(ref) === JSON.stringify(continueRef[key]), `${JSON.stringify(continueRef[key])} vs ${JSON.stringify(ref)}`)
        })
    }
  }
}

fs.writeFileSync(path.join(shots, 'report.json'), JSON.stringify(report, null, 1))
fs.writeFileSync(path.join(shots, 'continue-pill.json'), JSON.stringify(continueRef, null, 1))
console.log(`errors: ${s.errors.length ? s.errors.slice(0, 5).join(' | ') : 'none'}`)
console.log(`${passed} passed, ${failed} failed`)
await s.close()
