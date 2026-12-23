// When the server doesn't answer, every page says so (0.8.0). In 0.7.5
// Playlists, Favorites, Genres and Home were simply empty, a page whose
// request hung waited for ever, a new playlist was "created" although the
// server refused it, and listens were lost after 50 tries.
// Without the library on this computer: with it, pages show that (e2e-library.mjs).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-no-answer.mjs   ONLY=<regex>
import path from 'node:path'
import { api, launch, login, RIG, sleep, startProxy } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const proxy = await startProxy(4545)
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-no-answer'), fresh: true, login: false, library: false })
const { win } = s
await login(win, proxy.url)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  try {
    await fn()
  } catch (e) {
    check(name, false, String(e.message ?? e).split('\n')[0].slice(0, 200))
  } finally {
    await proxy.clear()
  }
}
const until = async (fn, ms = 8000, step = 200) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(step)
  }
}
const go = async (hash, ms = 0) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const act = (name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
const page = () => win.locator('#main-scroll-area').innerText().catch(() => '')
const offline = () => win.locator('[data-testid=offline-pill]').count()
const NO_ANSWER = /doesn't answer|Can't reach/
const EMPTY = /no playlists|no favorites|nothing found|no songs|no albums|no artists|no genres|create your first/i
const scrobbles = () => win.evaluate(() => JSON.parse(localStorage.getItem('clearplay_scrobble') ?? '{}').state)

try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  const songs = (await api('search3', { query: '', songCount: 60, albumCount: 5, artistCount: 5 })).searchResult3
  const long = songs.song.filter((x) => x.duration >= 15).slice(0, 5)
  const listName = `Rig wait ${Date.now() % 100000}`
  const made = (await api('createPlaylist', { name: listName, songId: long[0].id })).playlist
  const genre = long.find((x) => x.genre)?.genre ?? songs.song.find((x) => x.genre).genre
  await go('/settings-nowhere', 600)
  await win.evaluate(() => window.__cp.queryClient?.clear())

  await group('off', async () => {
    await proxy.setRules(['*:down'])
    const PAGES = [
      ['Playlists', '/library/playlists'],
      ['Favorites', '/library/favorites'],
      ['Genres', '/library/genres'],
      ['a genre', `/library/genres/${encodeURIComponent(genre)}`],
      ['Albums', '/library/albums'],
      ['Artists', '/library/artists'],
      ['Songs', '/library/songs'],
      ['an album', `/library/albums/${long[0].albumId}`],
      ['an artist', `/library/artists/${long[0].artistId}`],
      ['a playlist', `/library/playlists/${made.id}`],
      ['Home', '/'],
      ['Statistics', '/stats'],
    ]
    for (const [name, hash] of PAGES) {
      await go(hash, 250)
      const text = await until(async () => {
        const x = await page()
        return NO_ANSWER.test(x) || /couldn't|can't/i.test(x) ? x : null
      }, 6000)
      const x = text || (await page())
      check(`server off: ${name} says so`, Boolean(text) && NO_ANSWER.test(x) && !EMPTY.test(x), x.replace(/\s+/g, ' ').slice(0, 110))
      check(`server off: ${name} offers Retry`, (await win.locator('#main-scroll-area button').filter({ hasText: /try again|retry/i }).count()) > 0)
    }
    check('server off: the pill says so', (await offline()) > 0)
    // The server comes back: nobody has to press anything.
    await go('/library/playlists', 500)
    await proxy.clear()
    const back = await until(async () => (await page()).includes(listName), 65000)
    check('server back: the page loads by itself', back)
    check('server back: the pill goes', await until(async () => (await offline()) === 0, 3000))
  })

  await group('hangs', async () => {
    await win.evaluate(() => window.__cp.queryClient?.clear())
    await go('/settings-nowhere', 300)
    await proxy.setRules(['getGenres:hang'])
    await go('/library/genres')
    const t0 = Date.now()
    const said = await until(async () => NO_ANSWER.test(await page()), 25000)
    const ms = Date.now() - t0
    check('a request that hangs: the page says so after 15 s', said && ms > 10_000 && ms < 18_000, `${ms} ms`)
    check('one request that hangs is not "server off"', (await offline()) === 0)
  })

  await group('error', async () => {
    await win.evaluate(() => window.__cp.queryClient?.clear())
    await go('/settings-nowhere', 300)
    await proxy.setRules(['getPlaylists:500'])
    await go('/library/playlists')
    const text = await until(async () => {
      const x = await page()
      return /couldn't/i.test(x) ? x : null
    }, 6000)
    check('an error is an error, not "no answer" and not "empty"', Boolean(text) && !NO_ANSWER.test(text) && !EMPTY.test(text), text?.replace(/\s+/g, ' ').slice(0, 100))
  })

  await group('clicks', async () => {
    await go('/', 400)
    await win.evaluate(() => window.__cp.queryClient?.clear())
    await go('/library/playlists', 2500)
    await proxy.setRules(['createPlaylist:500', 'star:500', 'getAlbum:down'])
    await win.locator('#main-scroll-area button').filter({ has: win.locator('svg.lucide-plus') }).first().click()
    await win.locator('[role=dialog] input[name=name]').fill('Never made')
    await win.keyboard.press('Enter')
    await sleep(1500)
    const toast = await win.locator('.Toastify').innerText().catch(() => '')
    const typed = await win.locator('[role=dialog] input[name=name]').inputValue().catch(() => '')
    check('a playlist the server refuses is not "created"', /fail/i.test(toast) && !/success/i.test(toast), toast.slice(0, 80))
    check('and what was typed stays', typed === 'Never made', typed)
    await win.keyboard.press('Escape')
    await act('setSongList', long, 0)
    await sleep(500)
    const liked = await act('starCurrentSong')
    const pill = await until(async () => (await win.locator('body').innerText()).match(/The server couldn't do that[^\n]*/)?.[0], 3000)
    check('a heart the server refuses says so and stays as it was', liked === false && Boolean(pill), `${pill}`)
  })

  await group('listens', async () => {
    const me = await win.evaluate(() => window.__cp.app.getState().data.username)
    const url = await win.evaluate(() => window.__cp.app.getState().data.url)
    const listen = (id, time, more = {}) => ({ id, title: `t${time}`, artist: '', time, attempts: 0, ...more })
    const now = Date.now()
    // 700 of this account (a few from 0.7.5: no account), one of another.
    const pending = [
      ...Array.from({ length: 700 }, (_, i) => listen(long[i % long.length].id, now - 1_000_000 + i * 1000, i < 3 ? { attempts: 49 } : { account: `${me}@${url}` })),
      listen(long[0].id, now - 5000, { account: `somebody@${url}` }),
    ]
    await win.evaluate((p) => window.__cp.scrobble.setState({ pending: p }), pending)
    await proxy.setRules(['*:down'])
    for (let i = 0; i < 3; i++) {
      await win.evaluate(() => window.dispatchEvent(new Event('online')))
      await sleep(600)
    }
    const kept = (await scrobbles()).pending
    check('server off: every listen waits, also the 701st and the old ones', kept.length === 701, `${kept.length}`)
    await proxy.resetLog()
    await proxy.clear()
    await win.evaluate(() => window.dispatchEvent(new Event('online')))
    const left = await until(async () => {
      const p = (await scrobbles()).pending
      return p.length === 1 ? p : null
    }, 60000)
    check("server back: all of this account's are sent", Boolean(left), `${(await scrobbles()).pending.length} left`)
    check("another account's listen waits for that account", left?.[0]?.account === `somebody@${url}`)
  })
  await api('deletePlaylist', { id: made.id })
  // Requests that were refused on purpose are in the console, not page errors.
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
  proxy.stop()
}
process.exit(failed ? 1 : 0)
