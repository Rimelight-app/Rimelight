// Changes of a playlist's songs from its page (0.8.2), against a Navidrome of
// its own. The playlist on the server is what counts: after every step the
// server is asked what it holds. Whenever the app isn't sure that it shows
// what the server has, nothing may change there, and it has to say why.
// - Removing one and several songs, also while the file of another one is
//   missing: up to 0.64 the server then removes the wrong ones.
// - Dragging a song to another place, and the menu's "Move to top" and "Move to
//   end": a new order is only written over the very list that was on screen.
//
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-playlist-order.mjs
// ONLY=<regex> runs some groups; REPORT_ONLY=1 for another version; THEME.
import fs from 'node:fs'
import path from 'node:path'
import { ownServer } from './lib/own-server.mjs'
import { launch, RIG, sleep, startProxy } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const nd = await ownServer({
  rig: RIG,
  dir: path.join(RIG, 'playlist-order'),
  port: 4657,
})
const proxy = await startProxy(4658, [], nd.url)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(
    `${ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`,
  )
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
/** Too many songs for an address. */
const post = async (what, params) => {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params))
    for (const x of [v].flat()) body.append(k, String(x))
  const who = 'u=admin&p=test1234&v=1.16.1&c=phone&f=json'
  const r = await fetch(`${nd.url}/rest/${what}?${who}`, {
    method: 'POST',
    body,
  })
  const a = (await r.json())['subsonic-response']
  if (a.status !== 'ok') throw new Error(`${what}: ${a.error?.message}`)
  return a
}
const version = (await nd.api('ping')).serverVersion
/** Up to 0.64: a place counts the songs that are left out, too. */
const old = Number(/^0\.(\d+)/.exec(version)?.[1]) < 65
console.log(`Navidrome ${version}`)

const all = (
  await nd.api('search3', {
    query: '',
    songCount: 100,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song
// Those whose path is the file's own (Navidrome makes one up from the tags),
// and whose title says which song it is.
const SONGS = [
  ...new Map(
    all
      .filter((s) => fs.existsSync(path.join(nd.folder, s.path)))
      .map((s) => [s.title, s]),
  ).values(),
].slice(0, 12)
const titleOf = (id) => all.find((s) => s.id === id)?.title ?? id
const titles = (ids) => ids.map(titleOf).join(' | ')

const make = async (name, songs) =>
  (await nd.api('createPlaylist', { name, songId: songs.map((s) => s.id) }))
    .playlist.id
/** What the server holds: the songs it answers with, and how many it counts. */
const held = async (id) => {
  const ids = ((await nd.api('getPlaylist', { id })).playlist.entry ?? []).map(
    (s) => s.id,
  )
  const counted = (await nd.api('getPlaylists')).playlists.playlist.find(
    (p) => p.id === id,
  )?.songCount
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

const s = await launch({
  size: [1440, 900],
  userData: path.join(RIG, 'userdata-playlist-order'),
  login: false,
  fresh: true,
})
const { win } = s
await win.waitForFunction(() => window.__cp?.library)
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
await win.evaluate(
  (url) =>
    window.__cp.app
      .getState()
      .actions.saveConfig({ url, username: 'admin', password: 'test1234' }),
  proxy.url,
)
if (process.env.THEME)
  await win.evaluate(
    (t) => window.__cp.theme.getState().setTheme(t),
    process.env.THEME,
  )
await until(
  () =>
    win.evaluate(() => {
      const x = window.__cp.library.store.getState()
      return x.state?.checkedAt > 0 && x.progress.kind === 'idle'
    }),
  30_000,
)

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
        .map((el) => ({
          y: el.getBoundingClientRect().top,
          t: el.querySelector('span.font-medium')?.textContent,
        }))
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
  // A long one is drawn in part.
  const want = ids.map(titleOf).slice(0, 12).join()
  const ok = await until(
    async () => (await shown()).slice(0, 12).join() === want,
  )
  if (!ok)
    throw new Error(
      `the page shows ${(await shown()).join(' | ')} instead of ${titles(ids)}`,
    )
  await sleep(300)
}
const row = (n) => win.locator(`${ROW}[data-place="${n}"]`)
const press = async (n, o = {}) =>
  row(n).click({ position: { x: 640, y: 28 }, ...o })
const pill = () =>
  win
    .locator('[data-testid=message-pill]')
    .innerText({ timeout: 300 })
    .catch(() => '')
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
    check(
      `${name}: ran to its end`,
      false,
      String(e.message ?? e)
        .split('\n')[0]
        .slice(0, 300),
    )
    await win
      .screenshot({
        path: path.join(RIG, `playlist-order-${name.replace(/\W+/g, '-')}.png`),
      })
      .catch(() => {})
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
    let ok = await until(async () =>
      same((await held(id)).ids, [A, C, D, E, B]),
    )
    check(
      'one song: that one is gone, the other copy of it stays',
      ok,
      titles((await held(id)).ids),
    )
    check(
      'the page follows',
      await until(async () => (await shown()).length === 5),
      (await shown()).join(' | '),
    )
    await remove(0, 3)
    ok = await until(async () => same((await held(id)).ids, [C, D, B]))
    check('two songs: those two', ok, titles((await held(id)).ids))
    check('nothing is said about a problem', !(await pill()), await pill())
  })

  await group('remove while a file is missing', async () => {
    const id = await make('Missing', [A, B, C, D, E])
    await away(B)
    await open(id)
    check(
      'the page leaves the song out',
      (await shown()).length === 4,
      (await shown()).join(' | '),
    )
    // The third on the page is the fourth on the server.
    await remove(2)
    await sleep(1500)
    const said = await pill()
    await back(B)
    let { ids } = await held(id)
    if (old) {
      check(
        'one song: nothing is removed',
        same(ids, [A, B, C, D, E]),
        titles(ids),
      )
      check('and it says why', /missing/.test(said), said)
    } else {
      check(
        'one song: the right one is gone, the missing one is still there',
        same(ids, [A, B, C, E]),
        titles(ids),
      )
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
    check(
      'two songs: the right ones or none',
      old ? same(ids, [A, B, C, D, E]) : same(ids, [A, B, E]),
      titles(ids),
    )
    await quiet()
  })

  await group('remove from a list that has changed', async () => {
    const id = await make('Changing', [A, B, C, D, E])
    await open(id)
    // On the phone, a moment later: the page doesn't know it yet.
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 0 })
    await remove(1)
    await sleep(1500)
    check(
      'nothing is removed',
      same((await held(id)).ids, [B, C, D, E]),
      titles((await held(id)).ids),
    )
    check('and it says why', /changed/.test(await pill()), await pill())
    check(
      'the page shows the new list',
      await until(
        async () =>
          (await shown()).join() === [B, C, D, E].map((x) => x.title).join(),
      ),
      (await shown()).join(' | '),
    )
    await quiet()
    await remove(1)
    check(
      'then it works',
      await until(async () => same((await held(id)).ids, [B, D, E])),
      titles((await held(id)).ids),
    )
    // Changed while the menu is open: the song under it is another one by now.
    await open(id)
    await press(1, { button: 'right' })
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 0 })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(async () => (await shown()).length === 2)
    await win.getByRole('menuitem', { name: 'Remove from playlist' }).click()
    await sleep(500)
    const asks = await win
      .getByRole('button', { name: 'Remove', exact: true })
      .count()
    if (asks)
      await win.getByRole('button', { name: 'Remove', exact: true }).click()
    await sleep(1200)
    const { ids } = await held(id)
    // It was opened for D: that one goes, or none.
    check(
      'changed while the menu is open: no other song is removed',
      same(ids, [D, E]) || same(ids, [E]),
      titles(ids),
    )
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
    const chosen = await win.evaluate(
      (r) =>
        [...document.querySelectorAll(`${r}[data-state=selected]`)].map(
          (x) => x.querySelector('span.font-medium').textContent,
        ),
      ROW,
    )
    check(
      'a selected song stays the selected one, or none is',
      !chosen.length || chosen.join() === C.title,
      chosen.join(' | '),
    )
  })

  await group('remove without an answer', async () => {
    const id = await make('No answer', [A, B, C])
    await open(id)
    await proxy.setRules([
      'getPlaylist:drop',
      'getPlaylists:drop',
      'updatePlaylist:drop',
    ])
    await remove(1)
    check('it says so', Boolean(await until(pill)), await pill())
    await proxy.clear()
    await sleep(800)
    check(
      'nothing is removed',
      same((await held(id)).ids, [A, B, C]),
      titles((await held(id)).ids),
    )
    check('and the page still has all', (await shown()).length === 3)
    await quiet()
  })

  // ---------------------------------------------------------------- another order

  /** What the page scrolls in, and how much of it nothing lies over. */
  const free = () =>
    win.evaluate(() => {
      const el = document.querySelector('#main-scroll-area #scroll-viewport')
      const r = el.getBoundingClientRect()
      const page = el.querySelector('.lg-page')
      const pad = page && getComputedStyle(page)
      const bar = el.querySelector('[data-page-bar]')?.offsetHeight ?? 0
      return {
        top: r.top + (pad ? Number.parseFloat(pad.paddingTop) : bar),
        bottom: r.bottom - (pad ? Number.parseFloat(pad.paddingBottom) : 0),
      }
    })
  /** Where the drawn rows are, from top to bottom. */
  const places = () =>
    win.evaluate(
      (r) =>
        [...document.querySelectorAll(r)]
          .map((el) => ({
            t: el.querySelector('span.font-medium')?.textContent,
            y: el.getBoundingClientRect().top,
            n: Number(el.dataset.place),
            dragged: el.hasAttribute('data-dragging'),
          }))
          .sort((a, b) => a.y - b.y),
      ROW,
    )
  /** Takes the row at place `from` and holds it `rows` rows further down. */
  const lift = async (from, rows, { x = 640, steps = 8 } = {}) => {
    await row(from).scrollIntoViewIfNeeded()
    const b = await row(from).boundingBox()
    const y = b.y + 28
    await win.mouse.move(b.x + x, y)
    await win.mouse.down()
    await win.mouse.move(b.x + x, y + Math.sign(rows) * 8, { steps: 2 })
    await win.mouse.move(b.x + x, y + rows * 56, { steps })
    await sleep(250)
    return { x: b.x + x, y }
  }
  const drag = async (from, rows, o) => {
    await lift(from, rows, o)
    await win.mouse.up()
  }
  const order = (id, songs, ms) =>
    until(async () => same((await held(id)).ids, songs), ms)
  const pageIs = (songs, ms) =>
    until(
      async () => (await shown()).join() === songs.map((x) => x.title).join(),
      ms,
    )
  const writes = async () => {
    const { requests } = await proxy.log()
    return (requests.createPlaylist ?? 0) + (requests.updatePlaylist ?? 0)
  }
  /** No write came, also not a moment later. */
  const nothing = async () => {
    await sleep(700)
    return (await writes()) === 0
  }

  await group('move', async () => {
    const id = await make('Moving', [A, B, C, D, E])
    await nd.api('updatePlaylist', {
      playlistId: id,
      comment: 'My words',
      public: true,
    })
    const before = (await nd.api('getPlaylist', { id })).playlist
    await open(id)
    await lift(1, 2)
    let p = await places()
    check(
      'the dragged row is the one that was taken',
      p
        .filter((x) => x.dragged)
        .map((x) => x.t)
        .join() === B.title,
      JSON.stringify(p.filter((x) => x.dragged)),
    )
    check(
      'the others have made room',
      p.map((x) => x.t).join() === [A, C, D, B, E].map((x) => x.title).join(),
      p.map((x) => x.t).join(' | '),
    )
    const gaps = p.slice(1).map((x, i) => Math.round(x.y - p[i].y))
    check(
      'every row at its own height',
      gaps.every((g) => Math.abs(g - 56) <= 1),
      gaps.join(),
    )
    await win.mouse.up()
    // At once, not when the server has answered.
    await sleep(40)
    p = await places()
    check(
      'let go: the page has the new order at once',
      p.map((x) => x.t).join() === [A, C, D, B, E].map((x) => x.title).join(),
      p.map((x) => x.t).join(' | '),
    )
    check(
      'down by two: the server has it',
      await order(id, [A, C, D, B, E]),
      titles((await held(id)).ids),
    )
    check(
      'the numbers count from the top again',
      await until(async () => (await places()).every((x, i) => x.n === i)),
      (await places()).map((x) => x.n).join(),
    )
    await drag(4, -4)
    check(
      'up to the top',
      await order(id, [E, A, C, D, B]),
      titles((await held(id)).ids),
    )
    await drag(0, 9)
    check(
      'far below the last one: it is the last',
      await order(id, [A, C, D, B, E]),
      titles((await held(id)).ids),
    )
    await drag(3, -9)
    check(
      'far above the first one: it is the first',
      await order(id, [B, A, C, D, E]),
      titles((await held(id)).ids),
    )
    check(
      'the page shows it, too',
      await pageIs([B, A, C, D, E]),
      (await shown()).join(' | '),
    )
    const after = (await nd.api('getPlaylist', { id })).playlist
    check(
      'name, comment, public, creation and owner stay',
      [
        'id',
        'name',
        'comment',
        'public',
        'created',
        'owner',
        'songCount',
        'duration',
      ].every((k) => String(after[k]) === String(before[k])),
      JSON.stringify([before, after].map(({ entry, ...x }) => x)),
    )
    check('nothing is said about a problem', !(await pill()), await pill())
    // The library on this computer has it, too.
    await go('/library/songs', 400)
    await proxy.setRules(['*:down'])
    await go(`/library/playlists/${id}`)
    check(
      'opened again without the server: the new order',
      await pageIs([B, A, C, D, E]),
      (await shown()).join(' | '),
    )
    await proxy.clear()
    await until(() =>
      win.evaluate(() =>
        fetch('about:blank').then(
          () => true,
          () => true,
        ),
      ),
    )
    await sleep(500)
  })

  await group('move by the menu', async () => {
    const id = await make('Menu', [A, B, C, D, E])
    await open(id)
    await quiet()
    const entry = (name) => win.getByRole('menuitem', { name, exact: true })
    await press(3, { button: 'right' })
    await entry('Move to top').click()
    check(
      'Move to top',
      (await order(id, [D, A, B, C, E])) && (await pageIs([D, A, B, C, E])),
      titles((await held(id)).ids),
    )
    await press(1, { button: 'right' })
    await entry('Move to end').click()
    check(
      'Move to end',
      (await order(id, [D, B, C, E, A])) && (await pageIs([D, B, C, E, A])),
      titles((await held(id)).ids),
    )
    await press(0, { button: 'right' })
    const off = async (name) =>
      (await entry(name).getAttribute('data-disabled')) !== null
    check(
      'the first one: only to the end',
      (await off('Move to top')) && !(await off('Move to end')),
    )
    await win.keyboard.press('Escape')
    await press(4, { button: 'right' })
    check(
      'the last one: only to the top',
      !(await off('Move to top')) && (await off('Move to end')),
    )
    await win.keyboard.press('Escape')
    // By the keyboard alone, with the three dots.
    await row(2).locator('[data-act=more]').focus()
    await win.keyboard.press('Enter')
    await entry('Move to top').waitFor()
    for (
      let i = 0;
      i < 20 &&
      !(await entry('Move to top').evaluate(
        (el) => el === document.activeElement,
      ));
      i++
    ) {
      await win.keyboard.press('ArrowDown')
      await sleep(40)
    }
    await win.keyboard.press('Enter')
    check(
      'by the keyboard',
      await order(id, [C, D, B, E, A]),
      titles((await held(id)).ids),
    )
    const at = await until(
      () =>
        win.evaluate((r) => {
          const el = document.activeElement
          return el?.dataset.act === 'more' ? el.closest(r).dataset.place : null
        }, ROW),
      2000,
    )
    check('the keyboard stays at that place', at === '2', String(at))
    // Two selected songs: neither of the two.
    await press(0)
    await press(1, { modifiers: ['Control'] })
    await press(1, { button: 'right' })
    await entry('Remove from playlist').waitFor()
    check(
      'several songs: not in the menu',
      !(await entry('Move to top').count()) &&
        !(await entry('Move to end').count()),
    )
    await win.keyboard.press('Escape')
    await win.keyboard.press('Escape')
    // The phone changes it while the menu is open: the song it was opened for.
    await press(3, { button: 'right' })
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 0 })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(async () => (await shown()).length === 4)
    await entry('Move to top').click()
    await sleep(1500)
    const { ids } = await held(id)
    check(
      'changed while the menu is open: the song it was opened for moves, or none',
      same(ids, [E, D, B, A]) || same(ids, [D, B, E, A]),
      titles(ids),
    )
    await quiet()
  })

  await group('move a song that is in it twice', async () => {
    const id = await make('Twice', [A, B, A, C, A])
    await open(id)
    await drag(0, 3)
    check(
      'the first of three goes behind the others',
      await order(id, [B, A, C, A, A]),
      titles((await held(id)).ids),
    )
    await drag(4, -2)
    check(
      'the last of them up',
      await order(id, [B, A, A, C, A]),
      titles((await held(id)).ids),
    )
    check(
      'the page has it',
      await pageIs([B, A, A, C, A]),
      (await shown()).join(' | '),
    )
    check('none is lost', (await held(id)).counted === 5)
  })

  await group('several drags quickly', async () => {
    const id = await make('Quick', [A, B, C, D, E])
    await open(id)
    await proxy.setRules(['createPlaylist:delay=700'])
    await proxy.resetLog()
    const want = [A, B, C, D, E]
    for (const [from, to] of [
      [0, 4],
      [1, 3],
      [4, 0],
      [2, 1],
    ]) {
      await drag(from, to - from, { steps: 3 })
      want.splice(to, 0, ...want.splice(from, 1))
      await sleep(60)
      check(
        `${from} to ${to}: the page has the last order`,
        (await shown()).join() === want.map((x) => x.title).join(),
        (await shown()).join(' | '),
      )
    }
    check(
      'the server gets the last order',
      await order(id, want, 12_000),
      titles((await held(id)).ids),
    )
    const n = await writes()
    check(
      'without writing every one on the way',
      n >= 1 && n <= 4,
      `${n} writes`,
    )
    await sleep(1500)
    check(
      'it stays: nothing older comes after it',
      same((await held(id)).ids, want) &&
        (await shown()).join() === want.map((x) => x.title).join(),
      titles((await held(id)).ids),
    )
    // Moved and removed at once: one after the other.
    await drag(0, 2)
    want.splice(2, 0, ...want.splice(0, 1))
    await remove(0)
    want.splice(0, 1)
    check(
      'a song removed right after a drag',
      await order(id, want, 12_000),
      titles((await held(id)).ids),
    )
  })

  await group('move in a list that has changed', async () => {
    const id = await make('Phone', [A, B, C, D])
    await open(id)
    await proxy.resetLog()
    await nd.api('updatePlaylist', { playlistId: id, songIdToAdd: E.id })
    await drag(0, 2)
    check('nothing is written', await nothing(), `${await writes()} writes`)
    check(
      'the server keeps what the phone made of it',
      same((await held(id)).ids, [A, B, C, D, E]),
      titles((await held(id)).ids),
    )
    check('it says why', /changed/.test(await pill()), await pill())
    check(
      'the page shows the new list',
      await pageIs([A, B, C, D, E]),
      (await shown()).join(' | '),
    )
    await quiet()
    await drag(0, 1)
    check(
      'then it works',
      await order(id, [B, A, C, D, E]),
      titles((await held(id)).ids),
    )
    // It changes while a row is held: the drag ends, nothing moves.
    await lift(0, 2)
    await nd.api('updatePlaylist', { playlistId: id, songIndexToRemove: 4 })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(async () => (await shown()).length === 4)
    await proxy.resetLog()
    check(
      'changed under a held row: it is let go',
      await until(async () => !(await places()).some((x) => x.dragged)),
    )
    await win.mouse.up()
    check(
      'and nothing moves',
      (await nothing()) && same((await held(id)).ids, [B, A, C, D]),
      titles((await held(id)).ids),
    )
  })

  await group('move while a file is missing', async () => {
    const id = await make('Away', [A, B, C, D, E])
    await away(C)
    await open(id)
    check(
      'the page leaves the song out',
      (await shown()).length === 4,
      (await shown()).join(' | '),
    )
    await proxy.resetLog()
    await drag(0, 2)
    check('nothing is written', await nothing(), `${await writes()} writes`)
    const said = await pill()
    check('it says why', /missing/.test(said), said)
    check(
      'the old order is back on the page',
      await pageIs([A, B, D, E]),
      (await shown()).join(' | '),
    )
    await back(C)
    check(
      'when the file is back, so is the song, in its place',
      same((await held(id)).ids, [A, B, C, D, E]),
      titles((await held(id)).ids),
    )
    // The file goes while the page still shows all five.
    await quiet()
    await open(id)
    await away(C)
    await proxy.resetLog()
    await drag(0, 3)
    check(
      'gone a moment ago: nothing is written either',
      await nothing(),
      `${await writes()} writes`,
    )
    check('and it is said', Boolean(await pill()), await pill())
    await back(C)
    check(
      'all five are still there',
      same((await held(id)).ids, [A, B, C, D, E]),
      titles((await held(id)).ids),
    )
    await quiet()
  })

  await group('move without an answer', async () => {
    const id = await make('Silent', [A, B, C, D])
    await open(id)
    for (const [what, rules] of [
      ['the question', ['getPlaylist:drop', 'getPlaylists:drop']],
      ['the new order', ['createPlaylist:drop']],
      ['the new order (an error)', ['createPlaylist:500']],
    ]) {
      await proxy.setRules(rules)
      await drag(0, 2)
      check(
        `no answer to ${what}: the old order is back`,
        await until(
          async () =>
            (await shown()).join() ===
              [A, B, C, D].map((x) => x.title).join() && Boolean(await pill()),
          20_000,
        ),
        `${(await shown()).join(' | ')} – ${await pill()}`,
      )
      await proxy.clear()
      await sleep(600)
      check(
        'and the server has it',
        same((await held(id)).ids, [A, B, C, D]),
        titles((await held(id)).ids),
      )
      await quiet()
    }
    await until(() =>
      win.evaluate(() => !document.querySelector('[data-testid=offline-pill]')),
    )
    await drag(0, 2)
    check(
      'with the server back it works',
      await order(id, [B, C, A, D]),
      titles((await held(id)).ids),
    )
  })

  await group('playlists that are not ours to change', async () => {
    await nd.user('guest').catch(() => {})
    const theirs = (
      await nd.api(
        'createPlaylist',
        { name: 'Of the guest', songId: [A, B, C].map((x) => x.id) },
        'guest',
      )
    ).playlist.id
    await nd.api(
      'updatePlaylist',
      { playlistId: theirs, public: true },
      'guest',
    )
    fs.writeFileSync(
      path.join(nd.folder, 'Smart.nsp'),
      JSON.stringify({
        name: 'Smart',
        all: [{ gt: { duration: 1 } }],
        sort: 'title',
        limit: 6,
      }),
    )
    fs.writeFileSync(
      path.join(nd.folder, 'File.m3u'),
      `#EXTM3U\n#PLAYLIST:From a file\n${[A, B, C].map((x) => x.path).join('\n')}\n`,
    )
    await nd.scan()
    const lists = (await nd.api('getPlaylists')).playlists.playlist
    // As a guest, the admin's one is somebody else's (an admin may change all).
    const mine =
      lists.find((x) => x.name === 'Moving') ??
      lists.find((x) => x.owner === 'admin')
    for (const [what, list] of [
      ['a smart one', lists.find((x) => x.name === 'Smart')],
      ['one from a file', lists.find((x) => /From a file|File/.test(x.name))],
    ]) {
      if (!list) {
        check(
          `${what}: the server has it`,
          false,
          lists.map((x) => x.name).join(),
        )
        continue
      }
      await go('/library/songs', 300)
      await win.evaluate(() => window.__cp.library.checkNow())
      await go(`/library/playlists/${list.id}`)
      await until(async () => (await shown()).length >= 3)
      const was = await held(list.id)
      await proxy.resetLog()
      await lift(0, 2)
      const held1 = (await places()).some((x) => x.dragged)
      await win.mouse.up()
      check(
        `${what}: nothing can be dragged`,
        !held1 && (await nothing()) && same((await held(list.id)).ids, was.ids),
      )
      await win.keyboard.press('Escape')
      await press(1, { button: 'right' })
      await win.getByRole('menuitem', { name: 'Play next' }).waitFor()
      check(
        `${what}: not in its menu`,
        !(await win.getByRole('menuitem', { name: 'Move to top' }).count()),
      )
      await win.keyboard.press('Escape')
    }
    // The owner makes it readonly for us only when we aren't an admin.
    await nd.api('updatePlaylist', { playlistId: mine.id, public: true })
    await win.evaluate(
      (url) =>
        window.__cp.app
          .getState()
          .actions.saveConfig({ url, username: 'guest', password: 'test1234' }),
      proxy.url,
    )
    await until(
      () =>
        win.evaluate(() => {
          const x = window.__cp.library.store.getState()
          return (
            x.account?.startsWith('guest') &&
            x.state?.checkedAt > 0 &&
            x.progress.kind === 'idle'
          )
        }),
      30_000,
    )
    await go('/library/songs', 300)
    await go(`/library/playlists/${mine.id}`)
    await until(async () => (await shown()).length >= 3)
    const was = await held(mine.id)
    await proxy.resetLog()
    await lift(0, 2)
    const lifted = (await places()).some((x) => x.dragged)
    await win.mouse.up()
    check(
      "somebody else's: nothing can be dragged",
      !lifted && (await nothing()) && same((await held(mine.id)).ids, was.ids),
    )
    await win.evaluate(
      (url) =>
        window.__cp.app
          .getState()
          .actions.saveConfig({ url, username: 'admin', password: 'test1234' }),
      proxy.url,
    )
    await until(
      () =>
        win.evaluate(() => {
          const x = window.__cp.library.store.getState()
          return (
            x.account?.startsWith('admin') &&
            x.state?.checkedAt > 0 &&
            x.progress.kind === 'idle'
          )
        }),
      30_000,
    )
  })

  await group('what is no drag', async () => {
    const id = await make('Careful', [A, B, C, D, E])
    await open(id)
    await proxy.resetLog()
    const none = async (name) => {
      const { length } = (await places()).filter((x) => x.dragged)
      await win.mouse.up()
      check(
        name,
        !length &&
          (await nothing()) &&
          same((await held(id)).ids, [A, B, C, D, E]),
        length ? 'a row is dragged' : titles((await held(id)).ids),
      )
    }
    // Escape, and nothing else closes with it.
    const panel = () =>
      win.evaluate(
        () => window.__cp.player.getState().playerState.mainDrawerState,
      )
    await win.evaluate(
      (songs) => {
        const { actions } = window.__cp.player.getState()
        actions.setSongList(songs, 0)
        actions.setPlayingState(false)
      },
      SONGS.slice(5, 9),
    )
    await win.locator('[data-testid=player-queue-button]').click()
    await sleep(600)
    check('the Queue is open beside it', await panel())
    await lift(1, 2)
    check(
      'held',
      (await places()).some((x) => x.dragged),
    )
    await win.keyboard.press('Escape')
    await sleep(300)
    check(
      'Escape: it is back at its place, and the page as it was',
      (await shown()).join() === [A, B, C, D, E].map((x) => x.title).join(),
      (await shown()).join(' | '),
    )
    check('Escape: the Queue stays open', await panel())
    await none('Escape: let go, nothing has moved')
    await win.locator('[data-testid=player-queue-button]').click()
    await sleep(400)
    check(
      'Escape: no row is selected by it',
      !(await win.locator(`${ROW}[data-state=selected]`).count()),
    )
    // The click that ends a drag selects nothing; a plain click does.
    await drag(0, 1)
    await order(id, [B, A, C, D, E])
    check(
      'the click after a drag selects nothing',
      !(await win.locator(`${ROW}[data-state=selected]`).count()),
    )
    await drag(1, -1)
    await order(id, [A, B, C, D, E])
    await press(2)
    check(
      'a click selects',
      (await win.locator(`${ROW}[data-state=selected]`).count()) === 1,
    )
    await proxy.resetLog()
    await win.mouse.move(700, 400)
    const at = async (sel, name) => {
      const b = await row(1).locator(sel).first().boundingBox()
      await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await win.mouse.down()
      await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 90, {
        steps: 6,
      })
      await sleep(150)
      await none(name)
      await win.keyboard.press('Escape')
      await win.keyboard.press('Escape')
    }
    await at('a', "a link doesn't start a drag")
    await at('[data-act=more]', "the three dots don't")
    await at('button:not([data-act])', "the heart doesn't")
    // With the right button, and with Ctrl.
    let b = await row(1).boundingBox()
    await win.keyboard.down('Control')
    await win.mouse.move(b.x + 640, b.y + 28)
    await win.mouse.down()
    await win.mouse.move(b.x + 640, b.y + 130, { steps: 5 })
    await none('with Ctrl held it selects, and drags nothing')
    await win.keyboard.up('Control')
    // Sorted by a column, and searched.
    await win
      .getByRole('columnheader', { name: 'Title' })
      .getByRole('button')
      .click()
    await sleep(300)
    await lift(
      await win.evaluate(
        (r) =>
          Number(
            [...document.querySelectorAll(r)].sort(
              (x, y) =>
                x.getBoundingClientRect().top - y.getBoundingClientRect().top,
            )[1].dataset.place,
          ),
        ROW,
      ),
      2,
    )
    await none('sorted by a column: nothing can be dragged')
    await press(2, { button: 'right' })
    await win.getByRole('menuitem', { name: 'Play next' }).waitFor()
    check(
      'sorted by a column: not in the menu',
      !(await win.getByRole('menuitem', { name: 'Move to top' }).count()),
    )
    await win.keyboard.press('Escape')
    for (let i = 0; i < 2; i++)
      await win
        .getByRole('columnheader', { name: 'Title' })
        .getByRole('button')
        .click()
    await sleep(300)
    check(
      'its own order again',
      (await shown()).join() === [A, B, C, D, E].map((x) => x.title).join(),
    )
    await win
      .locator('#main-scroll-area')
      .getByRole('button', { name: 'Search in playlist' })
      .click()
    const box = win.locator('[data-testid=table-search] input')
    if (await box.count()) {
      await box.fill('e')
      await sleep(300)
      const n = Number(
        await win.locator(ROW).first().getAttribute('data-place'),
      )
      await lift(n, 1)
      await none('searched: nothing can be dragged')
      await box.fill('')
      await sleep(200)
    } else check('searched: the box is there', false)
    // The selected songs stay the selected ones.
    await win.keyboard.press('Escape')
    await press(1)
    await press(3, { modifiers: ['Control'] })
    await drag(0, 4)
    await order(id, [B, C, D, E, A])
    await sleep(300)
    const chosen = await win.evaluate(
      (r) =>
        [...document.querySelectorAll(`${r}[data-state=selected]`)]
          .map((x) => x.querySelector('span.font-medium').textContent)
          .sort()
          .join(),
      ROW,
    )
    check(
      'the selected songs stay the selected ones',
      chosen ===
        [B, D]
          .map((x) => x.title)
          .sort()
          .join(),
      chosen,
    )
    // The window loses the keyboard while a row is held.
    await proxy.resetLog()
    b = await lift(0, 2)
    await win.evaluate(() => window.dispatchEvent(new Event('blur')))
    await sleep(100)
    const still = (await places()).some((x) => x.dragged)
    await win.mouse.up()
    check(
      'the window loses the focus: let go, nothing moves',
      !still &&
        (await nothing()) &&
        same((await held(id)).ids, [B, C, D, E, A]),
    )
  })

  await group('a long one', async () => {
    const N = 9900
    // The small library over and over: the same song is in it hundreds of times.
    const long = Array.from(
      { length: N },
      (_, i) => all[(i * 7) % all.length].id,
    )
    const id = (await post('createPlaylist', { name: 'Long', songId: long }))
      .playlist.id
    check(`the server holds ${N} songs`, (await held(id)).ids.length === N)
    await open(id)
    await until(async () => (await win.locator(ROW).count()) > 8)
    const area = await free()
    const scrolled = () =>
      win.evaluate(
        () =>
          document.querySelector('#main-scroll-area #scroll-viewport')
            .scrollTop,
      )
    const want = [...long]
    const move = (from, to) => want.splice(to, 0, ...want.splice(from, 1))
    // Held at the lower edge: the page scrolls, the row stays in view.
    await row(3).scrollIntoViewIfNeeded()
    let b = await row(3).boundingBox()
    const x = b.x + 640
    await win.mouse.move(x, b.y + 28)
    await win.mouse.down()
    await win.mouse.move(x, b.y + 60, { steps: 4 })
    await win.mouse.move(x, area.bottom - 6, { steps: 6 })
    const top = await scrolled()
    const seen = []
    for (let i = 0; i < 12; i++) {
      await win.mouse.move(x + (i % 2 ? 3 : -3), area.bottom - 6)
      await sleep(100)
      seen.push(
        await win.evaluate((r) => {
          const el = document.querySelector(`${r}[data-dragging]`)
          const y = el?.getBoundingClientRect()
          const ys = [...document.querySelectorAll(`${r}:not([data-dragging])`)]
            .map((e) => Math.round(e.getBoundingClientRect().top))
            .sort((p, q) => p - q)
          const overlaps = ys.filter((v, i) => i && v - ys[i - 1] < 20).length
          return { top: y?.top, bottom: y?.bottom, overlaps }
        }, ROW),
      )
    }
    const far = (await scrolled()) - top
    check(
      'held at the lower edge: the page scrolls',
      far > 200,
      `${Math.round(far)} px in 1.2 s`,
    )
    check(
      'the held row stays where nothing lies over it',
      seen.every((r) => r.top >= area.top - 1 && r.bottom <= area.bottom + 1),
      JSON.stringify([
        area,
        seen.find(
          (r) => !(r.top >= area.top - 1 && r.bottom <= area.bottom + 1),
        ),
      ]),
    )
    const heap = seen.filter((r) => r.overlaps > 1)
    check('no rows on top of each other', !heap.length, JSON.stringify(heap[0]))
    await win.mouse.move(x, (area.top + area.bottom) / 2, { steps: 4 })
    await sleep(300)
    let to = (await places()).findIndex((r) => r.dragged)
    to = (await places())[to - 1].n
    await win.mouse.up()
    move(3, to)
    const t0 = Date.now()
    check(
      `dropped at ${to + 1}: the server has all ${N} in that order`,
      await until(
        async () => (await held(id)).ids.join() === want.join(),
        30_000,
      ),
      `${Date.now() - t0} ms, ${(await held(id)).ids.length} songs`,
    )
    // And up again, at the upper edge.
    await sleep(500)
    const first = (await places()).find((r) => r.y > area.top + 120)
    b = await row(first.n).boundingBox()
    await win.mouse.move(x, b.y + 28)
    await win.mouse.down()
    await win.mouse.move(x, b.y + 10, { steps: 3 })
    await win.mouse.move(x, area.top - 30, { steps: 4 })
    const from = await scrolled()
    await until(async () => (await scrolled()) < 2, 15_000)
    // The page's own top may stay above it: no further than the first song.
    await sleep(1000)
    const up = await places()
    check(
      'held at the upper edge: up to the first song, no further',
      from > (await scrolled()) &&
        up.findIndex((r) => r.dragged) === 0 &&
        Math.abs(up[0].y - area.top) < 60,
      `${Math.round(from)} -> ${Math.round(await scrolled())}, the row at ${Math.round(up[0].y)}, free from ${Math.round(area.top)}`,
    )
    await win.mouse.up()
    move(first.n, 0)
    check(
      'dropped there: the server has it',
      await until(
        async () => (await held(id)).ids.join() === want.join(),
        30_000,
      ),
    )
    await sleep(400)
    await press(2, { button: 'right' })
    await win.getByRole('menuitem', { name: 'Move to end' }).click()
    move(2, N - 1)
    check(
      'Move to end',
      await until(
        async () => (await held(id)).ids.join() === want.join(),
        30_000,
      ),
    )
    await win.evaluate(
      () =>
        (document.querySelector(
          '#main-scroll-area #scroll-viewport',
        ).scrollTop = 1e9),
    )
    await until(async () => (await places()).at(-1)?.n === N - 1)
    check(
      'and it is the last on the page',
      (await places()).at(-1).t === titleOf(want.at(-1)),
      (await places()).at(-1).t,
    )
    await press(N - 1, { button: 'right' })
    await win.getByRole('menuitem', { name: 'Move to top' }).click()
    move(N - 1, 0)
    check(
      'Move to top',
      await until(
        async () => (await held(id)).ids.join() === want.join(),
        30_000,
      ),
    )
    check('the page stays where it is', (await places()).at(-1).n === N - 1)
    check('nothing is said about a problem', !(await pill()), await pill())
  })

  await group('one that is too long', async () => {
    // Navidrome takes 10 000 values in one request: it is made in two.
    const some = Array.from({ length: 9901 }, (_, i) => all[i % all.length].id)
    const id = (
      await post('createPlaylist', {
        name: 'Too long',
        songId: some.slice(0, 9000),
      })
    ).playlist.id
    await post('updatePlaylist', {
      playlistId: id,
      songIdToAdd: some.slice(9000),
    })
    await open(id)
    await proxy.resetLog()
    await drag(0, 2)
    await sleep(300)
    check('it says why', /9\u202f900 songs/.test(await pill()), await pill())
    check(
      'the song is back at its place',
      (await shown())[0] === titleOf(some[0]),
    )
    check(
      'nothing is written',
      (await nothing()) && (await held(id)).ids.join() === some.join(),
    )
  })
} finally {
  check('no error on the way', s.errors.length === 0, s.errors.join(' | '))
  await s.close()
  await proxy.stop?.()
  await nd.stop()
}
console.log(`\n${failed ? `${failed} failed` : 'all passed'}`)
process.exit(failed ? 1 : 0)
