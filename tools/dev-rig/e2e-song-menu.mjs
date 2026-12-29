// The menu of a song (0.8.2), against a Navidrome of its own.
// - Its entries and their order, in a page's table, behind the three dots, for
//   several selected songs and in the queue; Go to album, Go to artist (one,
//   several, on their own pages), Like for one and for all.
// - A like shows at every heart: the row, the player, the fullscreen player,
//   the mini player, also when it changes on the phone.
// - In the queue: Remove from queue takes out the very entry the menu was
//   opened for, also when the queue moves on meanwhile, and never touches a
//   playlist whose page is open behind it. Menu key, Shift+F10, Escape, drag.
//
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-song-menu.mjs
// ONLY=<regex> runs some groups; THEME=liquid-glass.
import path from 'node:path'
import { ownServer } from './lib/own-server.mjs'
import { launch, RIG, sleep, startProxy } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const nd = await ownServer({ rig: RIG, dir: path.join(RIG, 'song-menu'), port: 4659 })
const proxy = await startProxy(4660, [], nd.url)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const until = async (fn, ms = 6000, step = 80) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(step)
  }
}
const found = (await nd.api('search3', { query: '', songCount: 100, albumCount: 50, artistCount: 50 })).searchResult3
const albumOf = (name) => found.album.find((a) => a.name === name)
const songsOf = async (album) => (await nd.api('getAlbum', { id: album.id })).album.song
const tides = albumOf('Neon Tides')
const twins = albumOf('Twin Signals')
const TIDES = await songsOf(tides)
/** By two artists. */
const DUO = (await songsOf(twins)).find((x) => x.artists.length > 1)

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-song-menu'), login: false, fresh: true })
const { win } = s
await win.waitForFunction(() => window.__cp?.library)
await win.evaluate((t) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  if (t) window.__cp.theme.getState().setTheme(t)
}, process.env.THEME)
await win.evaluate((url) => window.__cp.app.getState().actions.saveConfig({ url, username: 'admin', password: 'test1234' }), proxy.url)
await until(() => win.evaluate(() => {
  const x = window.__cp.library.store.getState()
  return x.state?.checkedAt > 0 && x.progress.kind === 'idle'
}), 30_000)

const ROW = '[data-test-id="table-row"]'
const go = async (hash, ms = 900) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const hash = () => win.evaluate(() => window.location.hash)
const player = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return {
      queue: p.songlist.currentList.map((x) => x.title),
      at: p.songlist.currentSongIndex,
      liked: p.playerState.currentSongStarred ?? typeof p.songlist.currentSong?.starred === 'string',
      panel: Boolean(p.playerState.mainDrawerState),
      full: p.fullscreen.isFullscreen,
    }
  })
const queue = async (songs, at = 0) => {
  await win.evaluate(
    ([l, i]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, i)
      a.setPlayingState(false)
    },
    [songs, at],
  )
  await sleep(500)
}
const row = (title) => win.locator(ROW).filter({ has: win.locator('span.font-medium', { hasText: new RegExp(`^${title}$`) }) }).first()
const menu = () => win.locator('[role=menu]').first()
const open = async (title, x = 620) => {
  await row(title).click({ button: 'right', position: { x, y: 28 } })
  await menu().waitFor()
  await sleep(250)
}
/** The entries from top to bottom, "–" for a line between them. */
const entries = () =>
  win.evaluate(() =>
    [...document.querySelector('[role=menu]').querySelectorAll('[role=menuitem],[role=separator],[data-testid=menu-rating-row]')]
      .map((e) => (e.getAttribute('role') === 'separator' ? '–' : e.innerText.trim()))
      .join(' · '),
  )
const pick = async (name) => {
  await win.getByRole('menuitem', { name, exact: true }).first().click()
  await sleep(700)
}
const close = async () => {
  await win.keyboard.press('Escape')
  await sleep(250)
  await win.keyboard.press('Escape')
  await sleep(250)
}
const heart = async (title) => (await row(title).getByRole('button', { name: 'Favorite' }).getAttribute('aria-pressed')) === 'true'
const onServer = async (id) => typeof (await nd.api('getSong', { id })).song.starred === 'string'
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  console.log(`--- ${name}`)
  try {
    await fn()
  } catch (e) {
    check(`${name}: ran to its end`, false, String(e.message ?? e).split('\n')[0].slice(0, 300))
    await win.screenshot({ path: path.join(RIG, `song-menu-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
    await close()
  } finally {
    await proxy.clear()
  }
}
/** Presses the arrow key until this entry has the keyboard. */
const arrowTo = async (name) => {
  // The pointer doesn't rest on the menu.
  await win.mouse.move(300, 20)
  await sleep(200)
  for (let i = 0; i < 14; i++) {
    if ((await win.evaluate(() => document.activeElement?.innerText.trim())) === name) return
    await win.keyboard.press('ArrowDown')
    // Radix moves on in a task of its own.
    await sleep(60)
  }
}
/** One playlist with an album column, where each title stands once. */
const mix = (await nd.api('createPlaylist', { name: 'Mix', songId: [...TIDES.slice(0, 5), DUO].map((x) => x.id) })).playlist.id
const MIX = `/library/playlists/${mix}`
const START = 'Play next · Add last · Start radio · –'
const END = 'Like · Rating · Download · – · Get info'

try {
  const [A, B, C, D, E] = TIDES

  await group('entries', async () => {
    await go('/library/songs', 1500)
    await win.locator(ROW).first().click({ button: 'right', position: { x: 620, y: 28 } })
    await sleep(400)
    let got = await entries()
    check('Songs: every entry in its order', got === `${START} · Add to playlist · – · Go to album · Go to artist · – · ${END} · – · 1 selected`, got)
    await close()
    // The three dots: the same, without the number of selected rows.
    await win.locator(ROW).first().hover()
    await win.locator(ROW).first().getByRole('button', { name: 'More options' }).click()
    await sleep(400)
    got = await entries()
    check('the three dots: the same', got === `${START} · Add to playlist · – · Go to album · Go to artist · – · ${END}`, got)
    await close()
    await go(MIX, 1200)
    await open(A.title)
    got = await entries()
    check('in a playlist with Remove from playlist', got === `${START} · Add to playlist · Move to top · Move to end · Remove from playlist · – · Go to album · Go to artist · – · ${END} · – · 1 selected`, got)
    await close()
    await go(`/library/albums/${tides.id}`)
    await open(A.title)
    got = await entries()
    check('on the album’s own page without Go to album', !got.includes('Go to album') && got.includes('Go to artist'), got)
    await close()
    // The server knows no top songs without the internet.
    await win.route(/\/rest\/getTopSongs/, (r) => r.fulfill({ json: { 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.66.0', openSubsonic: true, topSongs: { song: [A, B, DUO] } } } }))
    await go(`/library/artists/${A.artistId}`, 1800)
    // Left of the album's name, which is a link.
    await open(A.title, 250)
    got = await entries()
    check('on the artist’s own page without Go to artist', got.includes('Go to album') && !got.includes('Go to artist'), got)
    await close()
    await win.evaluate(() => window.__cp.app.getState().pages.setHideFavoritesSection?.(true))
    await go(`/library/albums/${tides.id}`)
    await open(A.title)
    got = await entries()
    check('with Favorites hidden without Like', !got.includes('Like') && got.includes('Rating'), got)
    await close()
    await win.evaluate(() => window.__cp.app.getState().pages.setHideFavoritesSection?.(false))
    // Without an id there is nowhere to go to.
    await win.evaluate(([key, title]) => {
      window.__cp.queryClient.setQueryData(['get-album', key], (a) => ({ ...a, song: a.song.map((x) => (x.title === title ? { ...x, artistId: undefined, artists: undefined, albumId: '' } : x)) }))
    }, [tides.id, B.title])
    await sleep(300)
    await open(B.title)
    got = await entries()
    check('a song without ids: neither Go to album nor Go to artist, and no empty part', !got.includes('Go to') && !got.includes('– · –'), got)
    await close()
  })

  await group('go to', async () => {
    await queue([A, B])
    await win.evaluate(() => window.__cp.player.getState().actions.toggleQueueAction())
    await go(MIX, 1500)
    check('the Queue panel is open', (await player()).panel)
    await open(C.title)
    await pick('Go to album')
    check('Go to album opens the album', (await hash()) === `#/library/albums/${tides.id}`, await hash())
    check('and closes the panel', !(await player()).panel)
    await go(MIX, 1200)
    await open(C.title)
    await pick('Go to artist')
    check('Go to artist opens the artist', (await hash()) === `#/library/artists/${C.artistId}`, await hash())
    // Two artists.
    const { artists } = DUO
    await go(MIX, 1200)
    await open(DUO.title)
    await win.getByRole('menuitem', { name: 'Go to artist' }).hover()
    await sleep(700)
    const names = await win.evaluate(() => [...document.querySelectorAll('[role=menu]')].at(-1).innerText.split('\n').map((x) => x.trim()).filter(Boolean).join(', '))
    check('several artists: a menu with their names', artists.length === 2 && names === artists.map((a) => a.name).join(', '), names)
    await win.screenshot({ path: path.join(RIG, `song-menu-artists-${process.env.THEME ?? 'glass'}.png`) })
    await pick(artists[1].name)
    check('the second one opens', (await hash()) === `#/library/artists/${artists[1].id}`, await hash())
    // Twelve of them: a list that scrolls, inside the window.
    await go(`/library/albums/${twins.id}`)
    await win.evaluate(([key, id]) => {
      const many = Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, name: i === 4 ? 'An Artist with a Name that is Much Too Long for This Menu' : `Artist ${i + 1}` }))
      window.__cp.queryClient.setQueryData(['get-album', key], (a) => ({ ...a, song: a.song.map((x) => (x.id === id ? { ...x, artists: many } : x)) }))
    }, [twins.id, DUO.id])
    await sleep(300)
    await open(DUO.title)
    await win.getByRole('menuitem', { name: 'Go to artist' }).hover()
    await sleep(700)
    const box = await win.evaluate(() => {
      const r = [...document.querySelectorAll('[role=menu]')].at(-1).getBoundingClientRect()
      return { h: r.height, w: r.width, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }
    })
    check('twelve artists: a list that scrolls, inside the window', box.inside && box.h < 320 && box.w <= 302, JSON.stringify(box))
    await win.screenshot({ path: path.join(RIG, `song-menu-many-${process.env.THEME ?? 'glass'}.png`) })
    await close()
    // By the keyboard, from the list to the submenu.
    await go(MIX, 1200)
    await open(DUO.title)
    await arrowTo('Go to artist')
    await win.keyboard.press('ArrowRight')
    await sleep(300)
    const first = await win.evaluate(() => `${document.activeElement?.getAttribute('role')} ${document.activeElement?.innerText.trim()}`)
    await win.keyboard.press('Enter')
    await sleep(800)
    check('and the first one by the keyboard', (await hash()) === `#/library/artists/${artists[0].id}`, `${first}, ${await hash()}`)
  })

  await group('like', async () => {
    await queue([A, B])
    await go(`/library/albums/${tides.id}`, 1200)
    check('nothing is liked yet', !(await heart(A.title)) && !(await player()).liked)
    await open(A.title)
    await pick('Like')
    check('Like in the menu: on the server', await onServer(A.id))
    check('the heart in the row follows', await until(() => heart(A.title)))
    check('the heart in the player follows', (await win.getByTestId('player-like-button').getAttribute('aria-pressed')) === 'true')
    await open(A.title)
    check('the menu says Remove like now', (await entries()).includes('– · Remove like · Rating'), await entries())
    await close()
    // Another page, whose list was read before the like.
    await win.getByTestId('player-like-button').click()
    await sleep(600)
    check('taken back in the player: the row follows', !(await heart(A.title)) && !(await onServer(A.id)))
    await win.getByTestId('player-like-button').click()
    await sleep(600)
    await win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
    await sleep(500)
    check('after the next song the row still knows it', await heart(A.title))
    await open(A.title)
    await pick('Remove like')
    check('Remove like in the menu', !(await heart(A.title)) && !(await onServer(A.id)))
    // On the phone.
    await open(B.title)
    await pick('Like')
    check('B is liked here', (await heart(B.title)) && (await player()).liked)
    await nd.api('unstar', { id: B.id })
    await win.evaluate(() => window.__cp.library.checkNow())
    check('taken back on the phone: every heart follows', await until(async () => !(await heart(B.title)) && !(await player()).liked))
    // Favorites follows a like in the player.
    await go('/library/favorites', 1000)
    await win.getByTestId('player-like-button').click()
    check('Favorites shows a song liked in the player at once', Boolean(await until(() => row(B.title).count())))
    await win.getByTestId('player-like-button').click()
    check('and lets it go', await until(async () => !(await row(B.title).count())))
  })

  await group('several', async () => {
    await queue([D, E])
    await go(`/library/albums/${tides.id}`, 1200)
    await nd.api('star', { id: B.id })
    await win.evaluate(() => window.__cp.library.checkNow())
    await until(() => heart(B.title))
    await row(A.title).click({ position: { x: 620, y: 28 } })
    await row(D.title).click({ position: { x: 620, y: 28 }, modifiers: ['Shift'] })
    await open(D.title)
    const got = await entries()
    check('four selected songs: what goes for all of them', got === 'Play next · Add last · – · Add to playlist · – · Like all · Rating · – · 4 selected', got)
    await proxy.resetLog()
    await pick('Like all')
    await until(() => heart(D.title))
    const { requests } = await proxy.log()
    check('Like all: one request', requests.star === 1, JSON.stringify(requests))
    const all = await Promise.all([A, B, C, D].map((x) => onServer(x.id)))
    check('all four are liked on the server', all.every(Boolean), all.join())
    check('and every heart shows it, the player’s, too', (await heart(A.title)) && (await heart(C.title)) && (await player()).liked)
    check('the others stay as they are', !(await onServer(E.id)) && !(await heart(E.title)))
    await row(A.title).click({ position: { x: 620, y: 28 } })
    await row(C.title).click({ position: { x: 620, y: 28 }, modifiers: ['Shift'] })
    await open(B.title)
    check('all of them liked: nothing left to like', (await win.getByRole('menuitem', { name: 'Like all' }).getAttribute('data-disabled')) !== null)
    await close()
    // No answer: nothing changes, and it is said.
    await proxy.setRules(['unstar:drop', 'star:drop'])
    await open(E.title)
    await pick('Like')
    check('without an answer nothing changes and it says so', !(await heart(E.title)) && (await win.getByTestId('message-pill').count()) === 1)
    // Alone it stands where every message stood before 0.8.2.
    const gap = await win.getByTestId('message-pill').evaluate((el) => innerHeight - el.getBoundingClientRect().bottom)
    check('the message stands 104 px above the lower edge', Math.abs(gap - 104) < 1, `${gap} px`)
    await proxy.clear()
    for (const x of [A, B, C, D]) await nd.api('unstar', { id: x.id })
    await win.evaluate(() => window.__cp.library.checkNow())
    await sleep(500)
  })

  // ------------------------------------------------------------ the queue
  const Q = (n) => `[role=list] [data-row-index="${n}"]`
  const inQueue = (n) => win.locator(Q(n)).last()
  const openQueue = async () => {
    if (!(await player()).panel) await win.evaluate(() => window.__cp.player.getState().actions.toggleQueueAction())
    await sleep(900)
  }
  const openAt = async (n) => {
    await inQueue(n).click({ button: 'right', position: { x: 150, y: 30 } })
    await sleep(400)
  }
  const isOpen = () => win.locator('[role=menu]').count()

  await group('queue', async () => {
    const id = (await nd.api('createPlaylist', { name: 'Behind', songId: [A.id, B.id, C.id, D.id] })).playlist.id
    const held = async () => ((await nd.api('getPlaylist', { id })).playlist.entry ?? []).map((x) => x.title).join()
    const before = await held()
    await win.evaluate(() => window.__cp.library.checkNow())
    await queue([A, B, C, B, D])
    await go(`/library/playlists/${id}`, 1500)
    await openQueue()
    await openAt(1)
    let got = await entries()
    check('its entries, with Remove from queue', got === `${START} · Add to playlist · Remove from queue · – · Go to album · Go to artist · – · ${END}`, got)
    check('the row stays lit while its menu is open', (await inQueue(1).getAttribute('data-menu')) !== null && (await win.locator('[data-menu]').count()) === 1)
    await win.screenshot({ path: path.join(RIG, `song-menu-queue-${process.env.THEME ?? 'glass'}.png`) })
    await win.keyboard.press('Escape')
    await sleep(500)
    check('Escape closes the menu, not the panel', !(await isOpen()) && (await player()).panel)
    check('and the row is no longer lit', (await win.locator('[data-menu]').count()) === 0)
    // The same song stands there twice: the second one.
    await openAt(3)
    await pick('Remove from queue')
    let p = await player()
    check('Remove from queue takes out this entry', p.queue.join() === [A, B, C, D].map((x) => x.title).join(), p.queue.join())
    check('with Undo', (await win.getByTestId('undo-pill').count()) === 1)
    check('the playlist behind it is as it was', (await held()) === before, await held())
    // The queue moves on while the menu is open.
    await openAt(2)
    await win.evaluate(() => {
      const a = window.__cp.player.getState().actions
      a.moveInQueue(0, 3)
    })
    await sleep(400)
    await pick('Remove from queue')
    p = await player()
    check('the queue changed meanwhile: still the song it was opened for', p.queue.join() === [B, D, A].map((x) => x.title).join(), p.queue.join())
    check('and still the playlist is as it was', (await held()) === before, await held())
    // Out of the queue by the time the entry is chosen.
    await openAt(0)
    await win.evaluate(() => {
      const st = window.__cp.player.getState()
      st.actions.removeQueueEntry(st.songlist.currentList[0].queueKey)
    })
    await sleep(300)
    await pick('Remove from queue')
    p = await player()
    check('gone already: nothing else goes', p.queue.join() === [D, A].map((x) => x.title).join(), p.queue.join())
    // Like in the queue.
    await openAt(0)
    await pick('Like')
    check('Like in the queue: on the server and in the player', await onServer(D.id))
    await openAt(0)
    got = await entries()
    check('then its menu says Remove like', got.includes('Remove like'), got)
    await pick('Remove like')
  })

  await group('queue by the keyboard', async () => {
    await queue([A, B, C, D, E])
    await go('/library/songs', 900)
    await openQueue()
    for (const key of ['Shift+F10', 'ContextMenu']) {
      await inQueue(1).focus()
      await win.keyboard.press(key)
      await sleep(400)
      const on = await win.evaluate(() => document.querySelector('[data-menu]')?.getAttribute('aria-label'))
      check(`${key} opens the menu of the row that has the keyboard`, (await isOpen()) > 0 && on?.includes((await player()).queue[1]), on)
      if (!(await isOpen())) continue
      await arrowTo('Remove from queue')
      await win.keyboard.press('Enter')
      await sleep(600)
      const at = await win.evaluate(() => document.activeElement?.closest('[data-row-index]')?.dataset.rowIndex)
      check(`${key}: after Remove from queue the keyboard is on the row in its place`, at === '1', at)
    }
    check('two songs are gone', (await player()).queue.join() === [A, D, E].map((x) => x.title).join(), (await player()).queue.join())
    await inQueue(0).focus()
    await win.keyboard.press('Shift+F10')
    await sleep(300)
    await win.keyboard.press('Escape')
    await sleep(400)
    const at = await win.evaluate(() => document.activeElement?.closest('[data-row-index]')?.dataset.rowIndex)
    check('Escape gives the keyboard back to the row', at === '0' && (await player()).panel, at)
  })

  await group('queue and a drag', async () => {
    await queue([A, B, C, D, E])
    await openQueue()
    const b = await inQueue(1).boundingBox()
    await win.mouse.move(b.x + 150, b.y + 30)
    await win.mouse.down()
    await win.mouse.move(b.x + 150, b.y + 60, { steps: 4 })
    await sleep(150)
    await win.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })), [b.x + 150, b.y + 60])
    await sleep(300)
    check('no menu while a song is dragged', !(await isOpen()))
    await win.keyboard.press('Escape')
    await win.mouse.up()
    await sleep(300)
    check('and the drag ends as always', (await player()).queue.join() === [A, B, C, D, E].map((x) => x.title).join())
  })

  await group('fullscreen player', async () => {
    await queue([A, B, C, D])
    if ((await player()).panel) await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
    await go('/library/songs', 900)
    await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(true))
    await sleep(1500)
    if (!(await win.locator('[role=dialog] [role=list] [data-row-index]').count())) {
      await win.locator('[role=dialog]').getByRole('button', { name: /queue/i }).first().click()
      await sleep(900)
    }
    await openAt(2)
    const got = await entries()
    check('the same menu in the fullscreen player', got.includes('Remove from queue') && got.includes('Go to album'), got)
    await win.screenshot({ path: path.join(RIG, `song-menu-fullscreen-${process.env.THEME ?? 'glass'}.png`) })
    await win.keyboard.press('Escape')
    await sleep(700)
    check('Escape closes only the menu', !(await isOpen()) && (await player()).full)
    await openAt(2)
    await pick('Remove from queue')
    check('Remove from queue', (await player()).queue.join() === [A, B, D].map((x) => x.title).join() && (await player()).full, (await player()).queue.join())
    // Its Undo can be seen and pressed there (until 0.8.1 it lay behind).
    const undo = win.getByTestId('undo-remove')
    const seen = async (id) => win.evaluate((id) => {
      const el = document.querySelector(`[data-testid=${id}]`)
      if (!el) return false
      const r = el.getBoundingClientRect()
      let o = 1
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
      // Pills let the pointer through: with the pointer on for a moment.
      const was = el.style.pointerEvents
      el.style.pointerEvents = 'auto'
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      el.style.pointerEvents = was
      return o > 0.95 && el.contains(top)
    }, id)
    check('Undo can be seen over the player', await seen('undo-pill'))
    await win.screenshot({ path: path.join(RIG, `song-menu-fullscreen-undo-${process.env.THEME ?? 'glass'}.png`) })
    await undo.click()
    await sleep(500)
    check('and brings the song back', (await player()).queue.join() === [A, B, C, D].map((x) => x.title).join() && (await player()).full, (await player()).queue.join())
    // Add to playlist, with the question and the message, over the player.
    await openAt(1)
    await win.getByRole('menuitem', { name: 'Add to playlist' }).hover()
    await sleep(900)
    await win.getByRole('menuitem', { name: 'Mix', exact: true }).click()
    await sleep(700)
    const box = win.getByTestId('already-there')
    check('the question whether to add it again stands over the player', (await box.count()) && (await seen('already-there')))
    await win.screenshot({ path: path.join(RIG, `song-menu-fullscreen-there-${process.env.THEME ?? 'glass'}.png`) })
    await win.keyboard.press('Escape')
    await sleep(600)
    check('Escape closes only the question', !(await box.count()) && (await player()).full)
    await openAt(1)
    await win.getByRole('menuitem', { name: 'Add to playlist' }).hover()
    await sleep(900)
    await win.getByRole('menuitem', { name: 'Mix', exact: true }).click()
    await sleep(700)
    await box.getByRole('button', { name: 'Add anyway' }).click()
    await until(() => win.getByTestId('message-pill').count())
    await sleep(350)
    check('and so does the message that it was added', (await player()).full && (await seen('message-pill')))
    await win.screenshot({ path: path.join(RIG, `song-menu-fullscreen-added-${process.env.THEME ?? 'glass'}.png`) })
    await openAt(1)
    await pick('Get info')
    check('the song’s details stand over the player', (await win.locator('[role=dialog]').filter({ hasText: 'Song Details' }).count()) === 1 && (await player()).full)
    await win.keyboard.press('Escape')
    await sleep(600)
    check('Escape closes only them', !(await win.locator('[role=dialog]').filter({ hasText: 'Song Details' }).count()) && (await player()).full)
    await openAt(1)
    await pick('Go to album')
    await sleep(900)
    check('Go to album closes the player and opens the album', !(await player()).full && (await hash()) === `#/library/albums/${tides.id}`, await hash())
    check('and the page can be used', (await row(A.title).count()) === 1 && (await win.evaluate(() => document.elementFromPoint(700, 500)?.closest('#main-scroll-area') !== null)))
  })
} finally {
  check('no error on the way', s.errors.length === 0, s.errors.join(' | '))
  await s.close()
  await proxy.stop?.()
  await nd.stop()
}
console.log(`\n${failed ? `${failed} failed` : 'all passed'}`)
process.exit(failed ? 1 : 0)
