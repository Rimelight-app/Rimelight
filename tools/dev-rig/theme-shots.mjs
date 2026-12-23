// 0.7.0: screenshots of every line of the Liquid Glass checklist (G), for one
// theme, on a frozen clock so two runs (two builds) compare pixel by pixel
// with perf/pixel-diff.mjs. Used for the Glass baseline taken on 0.6.9 before
// any change, the Glass/other-theme comparison after, and the Liquid Glass
// shots over a bright and a dark cover.
// Needs the big library (make_big_library.py into $RIG/music/Big) and a scan.
// Usage (from tools/dev-rig):
//   SIZE=1440x900 perf/xrun.sh node theme-shots.mjs <out dir>
//   THEME=glass|liquid-glass|...   COVER=real|bright|dark   ONLY=<regex on shot names>
//   REDUCE=1 (Reduce effects on), BACKDROP=off|dim|normal|vivid (Cover background)
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import {
  api,
  findAlbum,
  findPlaylist,
  launch,
  RIG,
  sleep,
} from './perf/lib.mjs'

const out = process.argv[2] || path.join(RIG, 'shots', 'theme')
fs.mkdirSync(out, { recursive: true })
const THEME = process.env.THEME || 'glass'
const COVER = process.env.COVER || 'real'
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const userData = path.join(
  RIG,
  process.env.USERDATA_NAME || 'userdata-theme-shots',
)

// ---- fixed covers (bright / dark) ----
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
  // bright: a warm white with a soft orange blob; dark: near-black with a deep blue blob
  bright: png(300, 300, (x, y) => {
    const d = Math.hypot(x - 90, y - 80) / 220
    return [
      250 - 10 * d,
      236 - 60 * (1 - Math.min(d, 1)),
      214 - 110 * (1 - Math.min(d, 1)),
    ].map((v) => Math.max(0, Math.min(255, Math.round(v))))
  }),
  dark: png(300, 300, (x, y) => {
    const d = Math.min(Math.hypot(x - 200, y - 220) / 200, 1)
    return [12 + 10 * (1 - d), 14 + 20 * (1 - d), 22 + 70 * (1 - d)].map(
      Math.round,
    )
  }),
  // contrast (follow-up 2): every cover but the playing album's is a vivid
  // blue-green, so a page's own covers differ from the playing song's.
  contrast: png(300, 300, (x, y) => {
    const d = Math.min(Math.hypot(x - 120, y - 110) / 260, 1)
    return [20 + 30 * d, 150 - 60 * d, 200 - 40 * d].map(Math.round)
  }),
}

// ---- server data the checklist needs (idempotent) ----
const songs = (await api('getRandomSongs', { size: 40 })).randomSongs.song ?? []
const starred = (await api('getStarred2')).starred2?.song ?? []
if (starred.length < 25)
  for (const s of songs.slice(0, 30)) await api('star', { id: s.id })
const radios =
  (await api('getInternetRadioStations')).internetRadioStations
    ?.internetRadioStation ?? []
if (!radios.length) {
  await api('createInternetRadioStation', {
    name: 'Rig Radio One',
    streamUrl: 'http://127.0.0.1:9/one.mp3',
    homepageUrl: 'http://127.0.0.1:9/',
  })
  await api('createInternetRadioStation', {
    name: 'Rig Radio Two',
    streamUrl: 'http://127.0.0.1:9/two.mp3',
  })
}

fs.rmSync(userData, { recursive: true, force: true })
const s = await launch({
  userData,
  size: (process.env.SHOT_SIZE || '1440x900').split('x').map(Number),
})
const { app, win, cdp } = s
// Random and "last played" lists in a fixed order (0.8.0), so Home, genre
// pages and "more like this" show the same albums in every run.
await win.context().route(/\/rest\/getAlbumList2?\b.*type=(random|recent|frequent)/, (route) =>
  route.continue({ url: route.request().url().replace(/type=(random|recent|frequent)/, 'type=alphabeticalByName') }),
)
await win.context().route(/\/rest\/getRandomSongs\b/, async (route) => {
  const url = `${route.request().url().replace('getRandomSongs', 'getSongsByGenre')}&genre=Rock`
  const response = await route.fetch({ url })
  const body = (await response.text()).replace('"songsByGenre"', '"randomSongs"')
  await route.fulfill({ response, body })
})
if (COVER === 'contrast') {
  const fault = await findAlbum('Fault Test')
  const full = (await api('getAlbum', { id: fault.id })).album
  const keep = [fault.id, ...(full.song ?? []).map((x) => x.id)]
  await win.route(/\/rest\/getCoverArt/, (route) =>
    keep.some((id) => route.request().url().includes(id))
      ? route.continue()
      : route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: covers.contrast,
        }),
  )
} else if (COVER !== 'real')
  await win.route(/\/rest\/getCoverArt/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: covers[COVER],
    }),
  )

// A fake update (for the "New Version Available!" window), as in e2e-frost.
await app.evaluate(({ ipcMain }) => {
  ipcMain.removeHandler('check-for-updates')
  ipcMain.handle('check-for-updates', () => ({
    isUpdateAvailable: true,
    updateInfo: {
      version: '9.9.9',
      releaseNotes:
        '## Rimelight 9.9.9\n\n- **Something new.** A line of release notes.\n- Smaller fixes.',
      files: [],
      path: '',
      sha512: '',
      releaseDate: '2026-12-13',
    },
    versionInfo: { version: '9.9.9' },
  }))
})
await win.evaluate(() =>
  window.__cp.app.getState().update.setRemindOnNextBoot(false),
)
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
// BACKDROP=off|dim|normal|vivid: Settings → Appearance → Cover background.
if (process.env.BACKDROP)
  await win.evaluate(
    (b) => window.__cp.settings.getState().set({ backdrop: b }),
    process.env.BACKDROP,
  )
if (process.env.REDUCE === '1')
  await win.evaluate(() =>
    window.__cp.effects.getState().setReduceEffects(true),
  )
await win.reload()
await sleep(4000)
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
await sleep(800)

// Frozen clock (canvas/backdrop animations), as in perf/views-pixels.mjs.
const freeze = () =>
  win.evaluate(() => {
    if (window.__clockFrozen) return
    window.__clockFrozen = true
    const realNow = performance.now.bind(performance)
    const realRaf = window.requestAnimationFrame.bind(window)
    window.__clock = realNow()
    performance.now = () => window.__clock
    window.requestAnimationFrame = (cb) => realRaf(() => cb(window.__clock))
  })
await freeze()
const advance = (ms) => win.evaluate((t) => (window.__clock += t), ms)

const done = []
const missed = []
async function shot(
  name,
  { settle = 700, keepFocus = false, mouse = true, finish = true } = {},
) {
  if (ONLY && !ONLY.test(name)) return
  if (finish) await advance(5000)
  await win.evaluate(
    ([keep, fin]) => {
      for (const a of fin ? document.getAnimations() : []) {
        // Infinite ones (skeleton pulse, spinners) can't finish: park them.
        try {
          if (a.effect?.getComputedTiming?.().iterations === Infinity) a.pause()
          else a.finish?.()
        } catch {}
      }
      if (!keep) document.activeElement?.blur?.()
    },
    [keepFocus, finish],
  )
  if (mouse) await win.mouse.move(2, 400)
  await sleep(settle)
  await win.screenshot({ path: path.join(out, `${name}.png`) })
  done.push(name)
  console.log(`saved ${name}`)
}
async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return
  try {
    await fn()
  } catch (e) {
    await win
      .screenshot({ path: path.join(out, `_miss-${name}.png`) })
      .catch(() => {})
    missed.push(
      `${name}: ${String(e.message ?? e)
        .split('\n')[0]
        .slice(0, 160)}`,
    )
    console.log(
      `MISSED ${name}: ${String(e.message ?? e)
        .split('\n')[0]
        .slice(0, 160)}`,
    )
    await win.keyboard.press('Escape').catch(() => {})
    await win.keyboard.press('Escape').catch(() => {})
  }
}
const go = async (hash, wait = 2500) => {
  await win.evaluate((h) => {
    window.location.hash = h
  }, hash)
  await sleep(wait)
}
const scrollMain = (y) =>
  win.evaluate((top) => {
    const v =
      document.querySelector(
        '#main-scroll-area [data-radix-scroll-area-viewport]',
      ) || document.querySelector('#main-scroll-area')
    v.scrollTop = top
  }, y)
const pressEscape = async () => {
  await win.keyboard.press('Escape')
  await sleep(300)
}
const store = (fn, arg) => win.evaluate(fn, arg)
async function openSettings(page) {
  await store((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(1200)
}
const closeSettings = () =>
  store(() => window.__cp.app.getState().settings.setOpenDialog(false)).then(
    () => sleep(600),
  )
const settingsScroll = (y) =>
  win.evaluate((top) => {
    const v = document.querySelector(
      '[role="dialog"].cp-settings-dialog main [data-radix-scroll-area-viewport]',
    )
    if (!v) return 0
    v.scrollTop = top
    return v.scrollHeight - v.clientHeight
  }, y)

const album = await findAlbum('Fault Test')
const multi = await findAlbum('Three Discs')
const bigAlbum = await findAlbum('Big Album')
const p300 = await findPlaylist('Playlist 300')
const p10k = await findPlaylist('Big Playlist 10000')
const artist = (await api('getArtist', { id: album.artistId })).artist
const genre = ((await api('getGenres')).genres.genre ?? []).sort(
  (a, b) => b.albumCount - a.albumCount,
)[0]

// A paused song at 0:00, so the player bar, the queue and the backdrop show.
await go(`/library/albums/${album.id}`)
await win
  .getByRole('button', { name: /^(Play all|Pause)$/ })
  .first()
  .click()
await sleep(1500)
await store(() => window.__cp.player.getState().actions.setPlayingState(false))
await sleep(400)
await store(() => {
  for (const el of document.querySelectorAll('audio')) el.currentTime = 0
  window.__cp.player.getState().actions.setProgress(0)
})
await sleep(800)
await cdp.send('Animation.enable').catch(() => {})

// ================================================================ pages
const pages = [
  ['p01-home', '/'],
  ['p03-search', '/search'],
  ['p05-albums', '/library/albums'],
  ['p08-artists', '/library/artists'],
  ['p10-songs', '/library/songs'],
  ['p12-playlists', '/library/playlists'],
  ['p13-favorites', '/library/favorites'],
  ['p14-genres', '/library/genres'],
  [
    'p15-genre',
    `/library/genres/${encodeURIComponent(genre?.value ?? 'Rock')}`,
  ],
  ['p16-album', `/library/albums/${album.id}`],
  ['p17-album-multi-disc', `/library/albums/${multi.id}`],
  ['p18-album-big', `/library/albums/${bigAlbum.id}`],
  ['p20-artist', `/library/artists/${artist.id}`],
  ['p21-playlist-300', `/library/playlists/${p300.id}`],
  ['p22-playlist-10000', `/library/playlists/${p10k.id}`],
  ['p24-radios', '/library/radios'],
  ['p25-podcasts', '/library/podcasts'],
  ['p26-latest-episodes', '/library/episodes/latest'],
  ['p27-stats', '/stats'],
  ['p28-now-playing', '/now-playing'],
  ['p29-error-page', '/library/no-such-page'],
]
// PANEL=1: the Queue panel stays open on the page shots (follow-up 4).
if (process.env.PANEL === '1')
  await store(() => window.__cp.player.getState().actions.toggleQueueAction())
for (const [name, hash] of pages)
  await step(name, async () => {
    await go(hash, 3200)
    await shot(name)
    // Scrolled: content under the bars (and the sticky header row of tables).
    if (
      /home|albums$|songs|favorites|album-big|playlist-|artists|genres|artist$/.test(
        name,
      )
    ) {
      await scrollMain(900)
      await sleep(900)
      await shot(`${name}-scrolled`)
      await scrollMain(0)
    }
  })

await step('p02-home-carousel-arrows', async () => {
  await go('/', 3000)
  await win.locator('[data-testid="header-carousel"]').first().hover()
  await sleep(500)
  await shot('p02-home-carousel-arrows', { mouse: false })
})
await step('p04-search-results', async () => {
  await go('/search', 2000)
  await win.keyboard.type('tide')
  await sleep(2500)
  await shot('p04-search-results', { keepFocus: true })
})
await step('p04b-search-empty', async () => {
  await go('/search', 2000)
  await win.keyboard.type('zzqqxxnothing')
  await sleep(2500)
  await shot('p04b-search-empty', { keepFocus: true })
})
await step('p06-albums-sort-menu', async () => {
  await go('/library/albums', 3000)
  // The filter / sort buttons of the Albums header.
  const btns = win.locator('#main-scroll-area button[aria-haspopup="menu"]')
  await btns.last().click()
  await sleep(700)
  await shot('p06-albums-sort-menu', { mouse: false })
  await pressEscape()
  await btns.first().click()
  await sleep(700)
  await shot('p07-albums-filter-menu', { mouse: false })
  await pressEscape()
})
await step('p07b-albums-genre-filter', async () => {
  await go(
    `/library/albums?filter=byGenre&genre=${encodeURIComponent(genre?.value ?? 'Rock')}`,
    3000,
  )
  await shot('p07b-albums-genre-filter')
})
await step('p09-artists-pagination', async () => {
  await go('/library/artists', 3000)
  await scrollMain(100000)
  await sleep(900)
  await shot('p09-artists-pagination')
})
await step('p23-playlist-10000-bottom', async () => {
  await go(`/library/playlists/${p10k.id}`, 3500)
  await scrollMain(10000000)
  await sleep(1500)
  await shot('p23-playlist-10000-bottom')
})

await step('p30-skeletons', async () => {
  // Hold the server's answers back so the loading placeholders show.
  const slow = async (route) => {
    await new Promise((r) => setTimeout(r, 6000))
    await route.continue().catch(() => {})
  }
  await win.route(
    /\/rest\/(getAlbumList2|getAlbum|getRandomSongs|getStarred2|getArtists)\b/,
    slow,
  )
  await win.evaluate(() => {
    window.location.hash = '/library/albums?skeleton=1'
  })
  await sleep(1200)
  await shot('p30-skeleton-albums', { finish: false, settle: 200 })
  await win.evaluate((h) => {
    window.location.hash = h
  }, `/library/albums/${bigAlbum.id}?skeleton=1`)
  await sleep(1200)
  await shot('p31-skeleton-album', { finish: false, settle: 200 })
  await win.evaluate(() => {
    window.location.hash = '/?skeleton=1'
  })
  await sleep(1200)
  await shot('p32-skeleton-home', { finish: false, settle: 200 })
  await win.unroute(
    /\/rest\/(getAlbumList2|getAlbum|getRandomSongs|getStarred2|getArtists)\b/,
  )
  await sleep(6500)
})

// ================================================================ main layout
await step('l01-player-bar', async () => {
  await go(`/library/albums/${album.id}`, 2500)
  await shot('l01-player-bar')
})
await step('l02-queue-panel', async () => {
  await store(() => window.__cp.player.getState().actions.toggleQueueAction())
  await sleep(1400)
  await shot('l02-queue-panel')
  await store(() => {
    const a = window.__cp.player.getState().actions
    a.setLyricsState(true)
    a.setQueueState(false)
  })
  await sleep(1400)
  await shot('l03-lyrics-panel')
  await store(() => window.__cp.player.getState().actions.closeDrawer())
  await sleep(900)
})
await step('l04-account-menu', async () => {
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await sleep(700)
  await shot('l04-account-menu', { mouse: false })
  await pressEscape()
})
await step('l05-tooltips', async () => {
  for (const [id, n] of [
    ['player-queue-button', 'l05-tooltip-queue'],
    ['track-quality', 'l06-tooltip-quality'],
  ]) {
    await win.mouse.move(700, 450)
    await win.locator(`[data-testid="${id}"]`).first().hover()
    await sleep(900)
    await shot(n, { mouse: false })
  }
  await win.mouse.move(700, 450)
  const nav = win.locator('nav a, nav button').first()
  await nav.hover()
  await sleep(900)
  await shot('l07-tooltip-rail', { mouse: false })
  // Follow-up 3: a tooltip in the queue panel too.
  await win.mouse.move(700, 450)
  await store(() => window.__cp.player.getState().actions.toggleQueueAction())
  await sleep(1200)
  const qa = win.locator('aside button:has(svg.lucide-cloud-upload)').first()
  if (await qa.count()) {
    await qa.hover()
    await sleep(900)
    await shot('l07c-tooltip-queue-panel', { mouse: false })
  }
  await win.mouse.move(700, 450)
  await store(() => window.__cp.player.getState().actions.closeDrawer())
  await sleep(900)
})
await step('l08-volume-popover', async () => {
  await win.mouse.move(700, 450)
  await win.locator('[data-testid="player-volume-popover-button"]').click()
  await sleep(700)
  await shot('l08-volume-popover', { mouse: false })
  await pressEscape()
})
await step('l09-sleep-timer', async () => {
  await win.locator('[data-testid="sleep-timer-button"]').click()
  await sleep(700)
  await shot('l09-sleep-timer-menu', { mouse: false })
  await pressEscape()
})
await step('l14-queue-popover', async () => {
  await win.mouse.move(700, 450)
  await win
    .locator('[data-testid="player-queue-button"]')
    .click({ button: 'right' })
  await sleep(800)
  await shot('l14-queue-popover', { mouse: false })
  await pressEscape()
})
await step('l10-seek-bubble', async () => {
  const box = await win
    .locator('[data-testid="player-progress-slider"]')
    .boundingBox()
  await win.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2)
  await win.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, {
    steps: 4,
  })
  await sleep(800)
  await shot('l10-seek-bubble', { mouse: false })
})
await step('l11-continue-pill', async () => {
  const offer = (kind, extra = {}) =>
    store(
      ([k, x]) =>
        window.__cp.handoff.setState({
          offer: {
            offer: {
              kind: k,
              device: 'Rimelight Android',
              song: { id: 'x', title: 'TORE UP', coverArt: '' },
              changed: new Date().toISOString(),
            },
            ...x,
          },
        }),
      [kind, extra],
    )
  await offer('playing')
  await sleep(600)
  await shot('l11-continue-pill-playing')
  await offer('paused')
  await sleep(600)
  await shot('l12-continue-pill-paused')
  // Hover on Continue and on × (follow-up 3: every state of the pill).
  await win.locator('[data-testid="handoff-continue"]').hover()
  await sleep(400)
  await shot('l12b-continue-pill-hover-continue', { mouse: false })
  await win.locator('[data-testid="handoff-dismiss"]').hover()
  await sleep(400)
  await shot('l12c-continue-pill-hover-dismiss', { mouse: false })
  await win.mouse.move(700, 450)
  await offer('saved')
  await sleep(600)
  await shot('l12d-continue-pill-saved')
  await store(() =>
    window.__cp.handoff.setState({
      offer: null,
      leftBehind: { device: 'Rimelight Android', song: null },
      leftBehindShown: true,
    }),
  )
  await sleep(600)
  await shot('l12e-continue-pill-left-behind')
  await store(() =>
    window.__cp.handoff.setState({ leftBehind: null, leftBehindShown: false }),
  )
  await store(() =>
    window.__cp.connection?.setState({
      unreachable: { since: Date.now(), reason: 'startup' },
    }),
  )
  await sleep(600)
  await shot('l12f-offline-pill')
  await store(() => window.__cp.connection?.setState({ unreachable: null }))
  await sleep(400)
})
await step('l13-queue-pill', async () => {
  // The queue pill shows when a song is added to the queue.
  await win
    .locator('[data-test-id="table-row"]')
    .nth(2)
    .click({ button: 'right' })
  await sleep(600)
  await win
    .getByRole('menuitem', { name: /^Add last$/ })
    .first()
    .click()
  await sleep(500)
  await shot('l13-queue-pill-and-toast', { settle: 200, finish: false })
})

// ================================================================ menus
await step('m01-context-menu', async () => {
  await go(`/library/albums/${album.id}`, 2500)
  await win
    .locator('[data-test-id="table-row"]')
    .nth(1)
    .click({ button: 'right' })
  await sleep(700)
  await shot('m01-context-menu', { mouse: false })
  const sub = win.getByRole('menuitem', { name: /Add to playlist/ }).first()
  await sub.hover()
  await sleep(800)
  await shot('m02-context-submenu-playlist', { mouse: false })
  await pressEscape()
  await pressEscape()
})
await step('m03-album-more-menu', async () => {
  await go(`/library/albums/${album.id}`, 2500)
  await win
    .locator('#main-scroll-area button[aria-haspopup="menu"]')
    .first()
    .click()
  await sleep(700)
  await shot('m03-album-more-menu', { mouse: false })
  await pressEscape()
})
await step('m04-grid-item-menu', async () => {
  await go('/library/albums', 3000)
  await win
    .locator('[data-testid="card-image"]')
    .first()
    .click({ button: 'right' })
  await sleep(700)
  await shot('m04-grid-item-menu', { mouse: false })
  await pressEscape()
})
await step('m05-pagination-select', async () => {
  await go('/library/artists', 3000)
  await scrollMain(100000)
  await sleep(800)
  await win.locator('#main-scroll-area button[role="combobox"]').last().click()
  await sleep(700)
  await shot('m05-pagination-select', { mouse: false })
  await pressEscape()
})

// ================================================================ windows
await step('w01-settings', async () => {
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
    await openSettings(page)
    await settingsScroll(0)
    await sleep(300)
    await shot(`w01-settings-${page}-0`)
    const max = await settingsScroll(0)
    let i = 1
    for (let y = 380; y < max + 380 && i < 8; y += 380, i++) {
      await settingsScroll(Math.min(y, max))
      await sleep(400)
      await shot(`w01-settings-${page}-${i}`)
    }
  }
})
await step('w02-settings-select', async () => {
  await openSettings('language')
  await win.locator('[role="dialog"] button[role="combobox"]').first().click()
  await sleep(700)
  await shot('w02-settings-select-language', { mouse: false })
  await pressEscape()
  await openSettings('audio')
  await win
    .locator('[role="dialog"] main svg.lucide-info')
    .first()
    .hover({ timeout: 3000 })
  await sleep(900)
  await shot('w03-settings-info-tooltip', { mouse: false })
  await closeSettings()
})
await step('w04-update', async () => {
  await store(() => window.__cp.app.getState().update.setOpenDialog(true))
  await sleep(1000)
  await shot('w04-update-window')
  await store(() => window.__cp.app.getState().update.setOpenDialog(false))
  await sleep(600)
})
await step('w05-create-playlist', async () => {
  await go('/library/playlists', 2500)
  await win
    .locator('#main-scroll-area button')
    .filter({ has: win.locator('svg.lucide-plus') })
    .first()
    .click()
  await sleep(900)
  await shot('w05-create-playlist')
  await pressEscape()
})
await step('w06-song-info', async () => {
  await go(`/library/albums/${album.id}`, 2500)
  await win
    .locator('[data-test-id="table-row"]')
    .nth(1)
    .click({ button: 'right' })
  await sleep(600)
  await win.getByRole('menuitem', { name: /info/i }).first().click()
  await sleep(1200)
  await shot('w06-song-info')
  await pressEscape()
})
await step('w07-shortcuts', async () => {
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await sleep(600)
  await win
    .getByRole('menuitem', { name: /shortcuts/i })
    .first()
    .click()
  await sleep(1000)
  await shot('w07-keyboard-shortcuts')
  await pressEscape()
})
await step('w08-logout-confirm', async () => {
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await sleep(600)
  await win
    .getByRole('menuitem', { name: /log ?out/i })
    .first()
    .click()
  await sleep(1000)
  await shot('w08-logout-confirm')
  await win
    .getByRole('button', { name: /^Cancel$/ })
    .last()
    .click()
  await sleep(600)
})
await step('w09-add-radio', async () => {
  await go('/library/radios', 2500)
  await win
    .getByRole('button', { name: /^Add Radio$/ })
    .first()
    .click()
  await sleep(900)
  await shot('w09-add-radio')
  await pressEscape()
})
await step('w10-command-menu', async () => {
  await go('/', 2500)
  await win.keyboard.press('Control+k')
  await sleep(800)
  await shot('w10-command-menu', { keepFocus: true })
  await win.keyboard.type('fault')
  await sleep(1500)
  await shot('w11-command-menu-results', { keepFocus: true })
  await pressEscape()
})
await step('w12-lightbox', async () => {
  await go(`/library/albums/${album.id}`, 2500)
  await win.locator('#cover-art-image').first().click()
  await sleep(1200)
  await shot('w12-cover-lightbox')
  await pressEscape()
})
await step('w13-remove-playlist', async () => {
  await go(`/library/playlists/${p300.id}`, 3000)
  await win
    .locator('#main-scroll-area button[aria-haspopup="menu"]')
    .first()
    .click()
  await sleep(600)
  await win
    .getByRole('menuitem', { name: /^Delete playlist$/ })
    .first()
    .click()
  await sleep(900)
  await shot('w13-remove-playlist-confirm')
  await win
    .getByRole('button', { name: /^Cancel$/ })
    .last()
    .click()
  await sleep(600)
})

// ================================================================ toasts
await step('t01-toast', async () => {
  await openSettings('servers')
  await win.locator('[data-testid="rescan-library"]').click()
  await win
    .locator('.Toastify')
    .getByText(/^Library rescanned/)
    .waitFor({ timeout: 15000 })
  await closeSettings()
  await sleep(300)
  await shot('t01-toast', { settle: 300, finish: false })
})

// ================================================================ fullscreen
await step('f01-fullscreen', async () => {
  await go(`/library/albums/${album.id}`, 2000)
  await win.locator('[data-testid="track-fullscreen-button"]').click()
  await sleep(2500)
  await shot('f01-fullscreen')
  await win.mouse.move(700, 800)
  await sleep(600)
  await shot('f02-fullscreen-controls', { mouse: false })
  await win.keyboard.press('Escape')
  await sleep(1500)
})

// ================================================================ login (last)
await step('z01-login', async () => {
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await sleep(600)
  await win
    .getByRole('menuitem', { name: /log ?out/i })
    .first()
    .click()
  await sleep(800)
  await win
    .getByRole('button', { name: /^Continue$/ })
    .last()
    .click()
  await sleep(3000)
  await shot('z01-login')
})

fs.writeFileSync(
  path.join(out, 'shots.json'),
  JSON.stringify({ theme: THEME, cover: COVER, done, missed }, null, 1),
)
console.log(`${done.length} shots, ${missed.length} missed`)
for (const m of missed) console.log(`  missed ${m}`)
console.log(
  `errors: ${s.errors.length ? s.errors.slice(0, 5).join(' | ') : 'none'}`,
)
await s.close()
