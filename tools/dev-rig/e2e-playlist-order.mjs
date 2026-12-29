// Changes of a playlist's songs from its page (0.8.2), against a Navidrome of
// its own. The playlist on the server is what counts: after every step the
// server is asked what it holds. Whenever the app isn't sure that it shows
// what the server has, nothing may change there, and it has to say why.
// - Removing one and several songs, also while the file of another one is
//   missing: up to 0.64 the server then removes the wrong ones.
//
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-playlist-order.mjs
// ONLY=<regex> runs some groups; REPORT_ONLY=1 for another version.
import fs from 'node:fs'
import path from 'node:path'
import { ownServer } from './lib/own-server.mjs'
import { launch, RIG, sleep, startProxy } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const nd = await ownServer({ rig: RIG, dir: path.join(RIG, 'playlist-order'), port: 4657 })
const proxy = await startProxy(4658, [], nd.url)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const until = async (fn, ms = 8000, step = 100) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(step)
  }
}
const version = (await nd.api('ping')).serverVersion
/** Up to 0.64: a place counts the songs that are left out, too. */
const old = Number(/^0\.(\d+)/.exec(version)?.[1]) < 65
console.log(`Navidrome ${version}`)

const all = (await nd.api('search3', { query: '', songCount: 100, albumCount: 0, artistCount: 0 })).searchResult3.song
// Those whose path is the file's own (Navidrome makes one up from the tags),
// and whose title says which song it is.
const SONGS = [...new Map(all.filter((s) => fs.existsSync(path.join(nd.folder, s.path))).map((s) => [s.title, s])).values()].slice(0, 12)
const titleOf = (id) => all.find((s) => s.id === id)?.title ?? id
const titles = (ids) => ids.map(titleOf).join(' | ')

const make = async (name, songs) =>
  (await nd.api('createPlaylist', { name, songId: songs.map((s) => s.id) })).playlist.id
/** What the server holds: the songs it answers with, and how many it counts. */
const held = async (id) => {
  const ids = ((await nd.api('getPlaylist', { id })).playlist.entry ?? []).map((s) => s.id)
  const counted = (await nd.api('getPlaylists')).playlists.playlist.find((p) => p.id === id)?.songCount
  return { ids, counted }
}
const file = (song) => path.join(nd.folder, song.path)
const away = async (song) => {
  fs.renameSync(file(song), `${file(song)}.away`)
  await nd.scan()
}
const back = async (song) => {
  fs.renameSync(`${file(song)}.away`, file(song))
  await nd.scan()
}

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-playlist-order'), login: false, fresh: true })
const { win } = s
await win.waitForFunction(() => window.__cp?.library)
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
await win.evaluate((url) => window.__cp.app.getState().actions.saveConfig({ url, username: 'admin', password: 'test1234' }), proxy.url)
await until(() => win.evaluate(() => {
  const x = window.__cp.library.store.getState()
  return x.state?.checkedAt > 0 && x.progress.kind === 'idle'
}), 30_000)

const ROW = '[data-test-id="table-row"]'
const go = async (hash, ms = 0) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
/** The rows on the page, from top to bottom. */
const shown = () =>
  win.evaluate(
    (r) =>
      [...document.querySelectorAll(r)]
        .map((el) => ({ y: el.getBoundingClientRect().top, t: el.querySelector('span.font-medium')?.textContent }))
        .sort((a, b) => a.y - b.y)
        .map((x) => x.t),
    ROW,
  )
/** Opens the playlist, and waits until the page has what the server has. */
const open = async (id) => {
  await go('/library/songs', 300)
  await win.evaluate(() => window.__cp.library.checkNow())
  await go(`/library/playlists/${id}`)
  const { ids } = await held(id)
  const want = ids.map(titleOf).join()
  const ok = await until(async () => (await shown()).join() === want)
  if (!ok) throw new Error(`the page shows ${(await shown()).join(' | ')} instead of ${titles(ids)}`)
  await sleep(300)
}
const row = (n) => win.locator(`${ROW}[data-place="${n}"]`)
const press = async (n, o = {}) => row(n).click({ position: { x: 640, y: 28 }, ...o })
const pill = () => win.locator('[data-testid=message-pill]').innerText({ timeout: 300 }).catch(() => '')
const quiet = () => until(async () => !(await pill()), 9000)
/** Right-click on place n (the others are selected with Ctrl), Remove, confirm. */
const remove = async (...places) => {
  await win.keyboard.press('Escape')
  await press(places[0])
  for (const p of places.slice(1)) await press(p, { modifiers: ['Control'] })
  await press(places.at(-1), { button: 'right' })
  await win.getByRole('menuitem', { name: 'Remove from playlist' }).click()
  await win.getByRole('button', { name: 'Remove', exact: true }).click()
}
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  console.log(`--- ${name}`)
  try {
    await fn()
  } catch (e) {
    check(`${name}: ran to its end`, false, String(e.message ?? e).split('\n')[0].slice(0, 300))
    await win.screenshot({ path: path.join(RIG, `playlist-order-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
    await win.keyboard.press('Escape')
    await win.keyboard.press('Escape')
  } finally {
    await proxy.clear()
  }
}
const same = (a, b) => a.join() === b.map((x) => x.id ?? x).join()

try {
  const [A, B, C, D, E] = SONGS

  await group('remove', async () => {
    const id = await make('Evening', [A, B, C, D, E, B])
    await open(id)
    await remove(1)
    let ok = await until(async () => same((await held(id)).ids, [A, C, D, E, B]))
    check('one song: that one is gone, the other copy of it stays', ok, titles((await held(id)).ids))
    check('the page follows', await until(async () => (await shown()).length === 5), (await shown()).join(' | '))
    await remove(0, 3)
    ok = await until(async () => same((await held(id)).ids, [C, D, B]))
    check('two songs: those two', ok, titles((await held(id)).ids))
    check('nothing is said about a problem', !(await pill()), await pill())
  })

  await group('remove while a file is missing', async () => {
    const id = await make('Missing', [A, B, C, D, E])
    await away(B)
    await open(id)
    check('the page leaves the song out', (await shown()).length === 4, (await shown()).join(' | '))
    // The third on the page is the fourth on the server.
    await remove(2)
    await sleep(1500)
    const said = await pill()
    await back(B)
    let { ids } = await held(id)
    if (old) {
      check('one song: nothing is removed', same(ids, [A, B, C, D, E]), titles(ids))
      check('and it says why', /missing/.test(said), said)
    } else {
      check('one song: the right one is gone, the missing one is still there', same(ids, [A, B, C, E]), titles(ids))
      check('nothing is said about a problem', !said, said)
    }
    const two = await make('Missing 2', [A, B, C, D, E])
    await quiet()
    await away(B)
    await open(two)
    await remove(1, 2)
    await sleep(1500)
    await back(B)
    ;({ ids } = await held(two))
    check('two songs: the right ones or none', old ? same(ids, [A, B, C, D, E]) : same(ids, [A, B, E]), titles(ids))
    await quiet()
  })

  await group('remove from a list that has changed', async () => {
    const id = await make('Changing', [A, B, C, D, E])
    await open(id)
    // On the phone, a moment later: the page doesn't know it yet.
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 0 })
    await remove(1)
    await sleep(1500)
    check('nothing is removed', same((await held(id)).ids, [B, C, D, E]), titles((await held(id)).ids))
    check('and it says why', /changed/.test(await pill()), await pill())
    check('the page shows the new list', await until(async () => (await shown()).join() === [B, C, D, E].map((x) => x.title).join()), (await shown()).join(' | '))
    await quiet()
    await remove(1)
    check('then it works', await until(async () => same((await held(id)).ids, [B, D, E])), titles((await held(id)).ids))
    // Changed while the menu is open: the song under it is another one by now.
    await open(id)
    await press(1, { button: 'right' })
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 0 })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(async () => (await shown()).length === 2)
    await win.getByRole('menuitem', { name: 'Remove from playlist' }).click()
    await sleep(500)
    const asks = await win.getByRole('button', { name: 'Remove', exact: true }).count()
    if (asks) await win.getByRole('button', { name: 'Remove', exact: true }).click()
    await sleep(1200)
    const { ids } = await held(id)
    // It was opened for D: that one goes, or none.
    check('changed while the menu is open: no other song is removed', same(ids, [D, E]) || same(ids, [E]), titles(ids))
    await win.keyboard.press('Escape')
    await quiet()
    // The same with a selected song: another one must not take its place.
    const three = await make('Selected', [A, B, C, D, E])
    await open(three)
    await press(2)
    await nd.api('updatePlaylist', { playlistId: three, songIndexToRemove: 0 })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(async () => (await shown()).length === 4)
    await sleep(300)
    const chosen = await win.evaluate((r) => [...document.querySelectorAll(`${r}[data-state=selected]`)].map((x) => x.querySelector('span.font-medium').textContent), ROW)
    check('a selected song stays the selected one, or none is', !chosen.length || chosen.join() === C.title, chosen.join(' | '))
  })

  await group('remove without an answer', async () => {
    const id = await make('No answer', [A, B, C])
    await open(id)
    await proxy.setRules(['getPlaylist:drop', 'getPlaylists:drop', 'updatePlaylist:drop'])
    await remove(1)
    check('it says so', Boolean(await until(pill)), await pill())
    await proxy.clear()
    await sleep(800)
    check('nothing is removed', same((await held(id)).ids, [A, B, C]), titles((await held(id)).ids))
    check('and the page still has all', (await shown()).length === 3)
    await quiet()
  })
} finally {
  check('no error on the way', s.errors.length === 0, s.errors.join(' | '))
  await s.close()
  await proxy.stop?.()
  await nd.stop()
}
console.log(`\n${failed ? `${failed} failed` : 'all passed'}`)
process.exit(failed ? 1 : 0)
