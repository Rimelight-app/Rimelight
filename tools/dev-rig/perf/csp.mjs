// Content-Security-Policy sweep: opens every view of the built app with the
// console open and reports CSP violations (console messages and
// securitypolicyviolation events) and page errors. Also:
//   - plays an HLS animated cover through hls.js (blob: worker, blob: media)
//     from a local fake artwork service
//   - fakes an available update and checks the release notes render
//     (sanitized: headings and lists kept, an <img onerror> dropped)
// One known report is allowed (see isExpectedEvent); any other report fails.
// CSP_EXTRA=1 adds an inline handler of its own on a page to show that.
// Run once per engine:
//   ENGINE=html perf/xrun.sh node perf/csp.mjs
//   ENGINE=mpv  perf/xrun.sh node perf/csp.mjs
import { startLiveCoverService } from '../lib/live-cover-service.mjs'
import {
  api,
  findAlbum,
  findPlaylist,
  go,
  launch,
  RIG,
  sleep,
  writeResult,
} from './lib.mjs'

// ---- fake animated-artwork service + HLS stream (any artist finds a stream)
const service = await startLiveCoverService({ rig: RIG, clip: 'testsrc' })
const artworkUrl = service.url
const hlsRequests = () =>
  Object.values(service.hls()).reduce((n, c) => n + c.playlist + c.segments, 0)

const s = await launch()
const { app, win } = s
const events = []
// securitypolicyviolation events, with the step they happened in; on every
// load (the update dialog step reloads the page).
const listen = () => {
  window.__cspEvents = []
  window.__cspStep = window.__cspStepAfterLoad ?? 'start'
  document.addEventListener('securitypolicyviolation', (e) =>
    window.__cspEvents.push({
      step: window.__cspStep,
      directive: e.effectiveDirective,
      violated: e.violatedDirective,
      blocked: e.blockedURI,
      source: e.sourceFile,
      line: e.lineNumber,
      sample: e.sample,
      disposition: e.disposition,
    }),
  )
}
await win.addInitScript(listen)
await win.evaluate(listen)
const step = (name) =>
  win.evaluate((n) => (window.__cspStep = n), name).catch(() => {})
const takeEvents = async () =>
  events.push(
    ...(await win
      .evaluate(() => window.__cspEvents.splice(0))
      .catch(() => [])),
  )
const visited = []
const consoleSteps = []
const visit = async (name, fn) => {
  const before = s.csp.length + s.errors.length
  const cspBefore = s.csp.length
  await step(name)
  try {
    await fn()
  } catch (e) {
    s.errors.push(`${name}: ${e.message.slice(0, 200)}`)
  }
  for (const text of s.csp.slice(cspBefore)) consoleSteps.push({ step: name, text })
  visited.push(
    `${name}${s.csp.length + s.errors.length > before ? ' (!)' : ''}`,
  )
}

const album = await findAlbum('Fault Test')
const bigAlbum = await findAlbum('Three Discs')
const playlist = await findPlaylist('Playlist 300')
const artist = (await api('getArtists')).artists.index[0].artist[0]

for (const [name, hash] of [
  ['home', '/'],
  ['albums', '/library/albums'],
  ['album', `/library/albums/${album.id}`],
  ['multi-disc album', `/library/albums/${bigAlbum.id}`],
  ['artists', '/library/artists'],
  ['artist', `/library/artists/${artist.id}`],
  ['songs', '/library/songs'],
  ['favorites', '/library/favorites'],
  ['playlists', '/library/playlists'],
  ['playlist', `/library/playlists/${playlist.id}`],
  ['genres', '/library/genres'],
  ['radios', '/library/radios'],
  ['now playing', '/now-playing'],
  ['stats', '/stats'],
  ['search', '/search?query=neon'],
]) {
  await visit(name, () => go(win, hash, 2000))
}

// CSP_EXTRA=1: an inline event handler of our own on a page, to show that
// the sweep fails on anything but the one report it allows.
if (process.env.CSP_EXTRA === '1') {
  await visit('extra inline handler', async () => {
    await win.evaluate(() => {
      const img = document.createElement('img')
      img.setAttribute('onerror', "document.title='EXTRA'")
      img.src = 'data:,x'
      document.body.append(img)
    })
    await sleep(800)
  })
}

// Play something so the player bar, lyrics and fullscreen have a song.
await visit('play album', async () => {
  await go(win, `/library/albums/${album.id}`, 2000)
  await win
    .getByRole('button', { name: /^(Play all|Pause)$/ })
    .first()
    .click()
  await sleep(3000)
})
await visit('queue panel', async () => {
  await win.evaluate(() =>
    window.__cp.player.getState().actions.setQueueState(true),
  )
  await sleep(1500)
  await win.evaluate(() =>
    window.__cp.player.getState().actions.setQueueState(false),
  )
})
await visit('lyrics panel', async () => {
  await win.evaluate(() =>
    window.__cp.player.getState().actions.setLyricsState?.(true),
  )
  await sleep(1500)
  await win.evaluate(() =>
    window.__cp.player.getState().actions.setLyricsState?.(false),
  )
})
await visit('ctrl+k', async () => {
  await win.keyboard.press('Control+k')
  await sleep(800)
  await win.keyboard.type('fault')
  await sleep(1200)
  await win.keyboard.press('Escape')
})
for (const page of [
  'servers',
  'appearance',
  'language',
  'audio',
  'content',
  'desktop',
  'privacy',
  'about',
]) {
  await visit(`settings: ${page}`, async () => {
    await win.evaluate((p) => {
      const st = window.__cp.app.getState().settings
      st.setCurrentPage(p)
      st.setOpenDialog(true)
    }, page)
    await sleep(1000)
  })
}
await win.evaluate(() =>
  window.__cp.app.getState().settings.setOpenDialog(false),
)
await sleep(500)

// Animated cover over HLS in the fullscreen player.
let hls = null
await visit('fullscreen + HLS animated cover', async () => {
  await win.evaluate((url) => {
    const a = window.__cp.app.getState().artwork
    a.setCustomUrlEnabled(true)
    a.setBaseUrl(url)
    a.setEnabled(true)
  }, artworkUrl)
  await win.evaluate(
    () =>
      window.__cp.player.getState().actions.setIsFullscreen?.(true) ??
      window.__cp.player.getState().fullscreen.setIsFullscreen(true),
  )
  await sleep(6000)
  hls = await win.evaluate(() => {
    const v = [...document.querySelectorAll('video')].find((x) => x.currentSrc)
    return v
      ? {
          src: v.currentSrc.slice(0, 40),
          time: v.currentTime,
          readyState: v.readyState,
          paused: v.paused,
        }
      : null
  })
  await win.evaluate(() =>
    window.__cp.player.getState().fullscreen.setIsFullscreen(false),
  )
  await sleep(800)
})

// Fake update: stub the main process's update check, reload the renderer.
let notes = null
await visit('update dialog', async () => {
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('check-for-updates')
    ipcMain.handle('check-for-updates', () => ({
      isUpdateAvailable: true,
      updateInfo: {
        version: '9.9.9',
        releaseNotes:
          '<h3>Fixed</h3><ul><li>Playback <strong>keeps going</strong> after a broken song.</li><li>See <a href="https://github.com/Rimelight-app/Rimelight">the repo</a>.</li></ul><img src=x onerror="document.title=\'CP-NOTES\'">',
      },
      versionInfo: { version: '9.9.9' },
    }))
  })
  await win.evaluate(() =>
    window.__cp.app.getState().update.setRemindOnNextBoot?.(false),
  )
  await takeEvents()
  await win.addInitScript(() => {
    window.__cspStepAfterLoad = 'update dialog'
  })
  await win.reload()
  await win.waitForLoadState('domcontentloaded')
  await step('update dialog')
  await sleep(4000)
  notes = await win.evaluate(() => {
    const body = document.querySelector('#update-info-body')
    return body
      ? {
          html: body.innerHTML.replace(/\s+/g, ' ').slice(0, 400),
          title: document.title,
          imgs: body.querySelectorAll('img').length,
        }
      : null
  })
})

await takeEvents()

/**
 * The one report Chromium 156 (Electron 45) makes that is no problem: the
 * update dialog's release notes go through DOMPurify, which parses them into
 * an inert document; the test's notes carry <img src=x onerror=...>, and
 * Chromium reports that inline handler against the page's CSP while
 * parsing. Nothing runs (the title check below) and DOMPurify drops the
 * img. The dialog sanitizes on each render, so the same report can come
 * once per render (1 on 0.6.3, 2 on 0.6.4 in the rig). Allowed: only in the
 * update dialog step, only exactly this report (an inline handler,
 * script-src-attr, from the file: page, line 1, no sample: the CSP has no
 * 'report-sample'), each event with its console line. Anything else fails.
 */
const isExpectedEvent = (e) =>
  e.step === 'update dialog' &&
  e.directive === 'script-src-attr' &&
  e.violated === 'script-src-attr' &&
  e.blocked === 'inline' &&
  e.source === 'file' &&
  e.line === 1 &&
  e.sample === '' &&
  e.disposition === 'enforce'
const EXPECTED_CONSOLE =
  "Executing inline event handler violates the following Content Security Policy directive 'script-src 'self''. Either the 'unsafe-inline' keyword, a hash ('sha256-...'), or a nonce ('nonce-...') is required to enable inline execution."
const isExpectedConsole = (c) =>
  c.step === 'update dialog' && c.text.startsWith(EXPECTED_CONSOLE)
const expectedEvents = events.filter(isExpectedEvent)
const expectedConsole = consoleSteps.filter(isExpectedConsole)
const allowed =
  expectedEvents.length >= 1 && expectedEvents.length === expectedConsole.length
    ? { count: expectedEvents.length, event: expectedEvents[0] }
    : null
const unexplained = allowed
  ? [
      ...consoleSteps.filter((c) => !isExpectedConsole(c)),
      ...events.filter((e) => !isExpectedEvent(e)),
    ]
  : [...consoleSteps, ...events]
const out = {
  engine: process.env.ENGINE || 'html',
  visited,
  allowedReport: allowed,
  cspViolations: unexplained,
  pageErrors: s.errors,
  hls,
  hlsRequests: hlsRequests(),
  updateNotes: notes,
}
console.log(JSON.stringify(out, null, 2))
writeResult('csp', out)
await s.close()
await service.close()
const notesRan = notes?.title === 'CP-NOTES' || (notes?.imgs ?? 0) > 0
process.exit(out.cspViolations.length || s.errors.length || notesRan ? 1 : 0)
