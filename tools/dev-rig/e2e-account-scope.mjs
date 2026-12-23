// What belongs to an account ends with it (0.8.0; the check in e2e-loading
// passed even with the clearing taken out). The first account's lists are
// loaded and on screen; then somebody else signs in while the server gives
// no answer at all. Nothing of the first account may show on any page.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-account-scope.mjs
import path from 'node:path'
import { findAlbum, launch, RIG, sleep } from './perf/lib.mjs'

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-account-scope'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
let silent = false
await win.route(/\/rest\//, async (route) => {
  if (silent) await sleep(60_000)
  await route.continue().catch(() => {})
})
const go = async (hash, ms = 2500) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const as = (name) =>
  win.evaluate((n) => window.__cp.app.setState((st) => {
      st.data.username = n
    }), name)
/** What a page lists: names in cards, rows and list entries. */
const listed = () =>
  win.evaluate(() => {
    const main = document.querySelector('#main-scroll-area')
    const cards = main?.querySelectorAll('[data-testid=card-image-link]').length ?? 0
    const rows = main?.querySelectorAll('[data-test-id=table-row]').length ?? 0
    const links = [...(main?.querySelectorAll('a[href*="/library/"]') ?? [])].filter((a) => /\/(albums|artists|playlists|genres)\/[^/?]+/.test(a.getAttribute('href'))).length
    return { cards, rows, links, any: cards + rows + links }
  })
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  const album = await findAlbum('Fault Test')
  const pages = [
    ['Home', '/'],
    ['Albums', '/library/albums'],
    ['Artists', '/library/artists'],
    ['Songs', '/library/songs'],
    ['Playlists', '/library/playlists'],
    ['Genres', '/library/genres'],
    ['an album', `/library/albums/${album.id}`],
  ]
  const before = {}
  for (const [name, hash] of pages) {
    await go(hash)
    before[name] = await listed()
  }
  silent = true
  await as('second')
  await sleep(300)
  for (const [name, hash] of pages) {
    await go(hash, 1300)
    const now = await listed()
    check(`${name}: somebody else sees nothing of the first account`, before[name].any > 0 && now.any === 0, `${before[name].any} before, ${now.any} now`)
  }
  // The first account comes back: its lists are asked for again, not lost.
  silent = false
  await as('admin')
  await go('/library/albums', 3500)
  const again = await listed()
  check('back as the first account: Albums loads again', again.cards > 10, `${again.cards} cards`)
  // Requests the silent server never answered are not page errors.
  const errors = s.errors.filter((e) => !/signal timed out|AbortError/.test(e))
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
