// The one list system of 0.8.0 (src/app/components/list): tables, queue and
// the grids of cards.
// - Rows and cards are reused: a long scroll makes and removes none, and a
//   playlist of 10 000 songs never has more than a screen and a half of them.
// - What they show is right after every kind of scroll: number, title, cover,
//   place. A cover that is still loading is hidden, never the last record's.
// - The keyboard goes through them in the order you see, and its place never
//   lands on the record that takes a row over.
// - Everything a table can do: selecting, ordering, searching, pages, discs,
//   its menus, its tooltips, hearts, playing. The same in 0.7.5.
// - The scrollbar: the thumb is where it should be, can be dragged, and the
//   bar can be pressed and turned with the wheel.
//
// Usage (from tools/dev-rig, big library): perf/xrun.sh node e2e-lists.mjs
// ONLY=<regex> runs some groups; REPORT_ONLY=1 for another version (the
// first group fails there: it is what is new).
import path from 'node:path'
import {
  api,
  findAlbum,
  findPlaylist,
  launch,
  RIG,
  sleep,
} from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail !== '' ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
  return ok
}
// Some time after a scan Navidrome gives a cover's name an ending of its own
// (al-ID → al-ID_hash): the lists asked for here may have the older name.
const picture = (name) => name?.replace(/_[0-9a-f]+$/, '')
const s = await launch({
  userData: path.join(RIG, 'userdata-lists'),
  fresh: true,
  size: [1440, 900],
})
const { win, cdp } = s
const VP = '#main-scroll-area [data-radix-scroll-area-viewport]'
const ROW = '[data-test-id="table-row"]'
const album = await findAlbum('Big Album')
const discs = await findAlbum('Three Discs')
const p300 = await findPlaylist('Playlist 300')
const p10k = await findPlaylist('Big Playlist 10000')
const songs300 = (await api('getPlaylist', { id: p300.id })).playlist.entry

const go = async (hash, ms = 1800) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const theme = async (t) => {
  await win.evaluate((x) => window.__cp.theme.getState().setTheme(x), t)
  await sleep(900)
}
const scroll = async (px, speed, x = 760, y = 480) => {
  await cdp.send('Input.synthesizeScrollGesture', {
    x,
    y,
    yDistance: -px,
    speed,
    gestureSourceType: 'mouse',
  })
  await sleep(250)
}
const top = (sel, y) =>
  win.evaluate(
    ([q, t]) => {
      document.querySelector(q).scrollTop = t
    },
    [sel, y],
  )
/** The rows (or cards) in view, from top to bottom. */
const inView = (rowSel, box = VP) =>
  win.evaluate(
    ([r, b]) => {
      const v = [...document.querySelectorAll(b)].at(-1).getBoundingClientRect()
      return [...document.querySelectorAll(`${b} ${r}`)]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(
          ({ r }) =>
            r.height > 0 && r.bottom > v.top + 1 && r.top < v.bottom - 1,
        )
        .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
        .map(({ el, r }) => {
          const img = el.querySelector('img')
          return {
            y: Math.round(r.top),
            x: Math.round(r.left),
            text: el.innerText.replace(/\s+/g, ' ').trim(),
            cover: img ? new URL(img.src).searchParams.get('id') : null,
            loaded: img ? img.complete && img.naturalWidth > 0 : null,
            opacity: img
              ? Number(
                  getComputedStyle(
                    img.closest('.lazy-load-image-background') ?? img,
                  ).opacity,
                )
              : null,
          }
        })
    },
    [rowSel, box],
  )
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  console.log(`--- ${name}`)
  try {
    await fn()
  } catch (e) {
    check(`${name}: ran to its end`, false, String(e).slice(0, 300))
  }
}

try {
  await win.evaluate(() =>
    window.__cp.app.getState().update.setOpenDialog(false),
  )
  await win.evaluate((l) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(l, 0)
    a.setPlayingState(false)
  }, songs300)
  await sleep(1500)

  // ----------------------------------------------------- height, place
  // As in 0.7.5. Genres have no cover and are 4 px lower.
  await group('height', async () => {
    const liked = (await api('getStarred2')).starred2?.song ?? []
    const mine = liked.length < 2 ? songs300.slice(0, 2) : []
    for (const x of mine) await api('star', { id: x.id })
    const pages = [
      ['songs', '/library/songs', 56],
      ['playlists', '/library/playlists', 56],
      ['favorites', '/library/favorites', 56],
      ['genres', '/library/genres', 52],
      ['album', `/library/albums/${album.id}`, 56],
      ['playlist', `/library/playlists/${p300.id}`, 56],
    ]
    for (const [name, hash, want] of pages) {
      await go(hash)
      const got = await win.evaluate(
        ([v, r]) => {
          const rows = [...document.querySelectorAll(`${v} ${r}`)]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.height > 0)
            .sort((a, b) => a.top - b.top)
          const steps = rows.slice(1).map((r, i) => r.top - rows[i].top)
          return [...new Set([...rows.map((r) => r.height), ...steps])]
        },
        [VP, ROW],
      )
      check(
        `${name}: rows of ${want} px, one right after the other`,
        got.length === 1 && Math.abs(got[0] - want) < 0.1,
        got.join(', '),
      )
    }
    for (const x of mine) await api('unstar', { id: x.id })
  })
  await group('place', async () => {
    const at = () =>
      win.evaluate((v) => document.querySelector(v).scrollTop, VP)
    await go('/library/albums', 2500)
    await top(VP, 900)
    await sleep(900)
    await go('/library/artists')
    await go('/library/albums', 2500)
    check('Albums is where it was left', (await at()) === 900, await at())
    // Left right after a scroll, before it has come to rest.
    for (const to of [0, 1400]) {
      await win.evaluate(
        async ([v, y]) => {
          document.querySelector(v).scrollTop = y
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
          window.location.hash = '/library/artists'
        },
        [VP, to],
      )
      await sleep(1800)
      await go('/library/albums', 2500)
      check(
        `also when left at once after a scroll to ${to}`,
        (await at()) === to,
        await at(),
      )
    }
  })

  // ------------------------------------------------------------ reused
  await group('reused', async () => {
    await win.evaluate(() =>
      window.__cp.app.getState().pages.setArtistsPageViewType?.('grid'),
    )
    const places = [
      ['Albums', '/library/albums', '[data-grid-key]', VP, 760],
      ['Artists', '/library/artists', '[data-grid-key]', VP, 760],
      ['Songs', '/library/songs', ROW, VP, 760],
      ['a playlist', `/library/playlists/${p300.id}`, ROW, VP, 760],
      [
        'the queue',
        null,
        '[data-row-index]',
        'aside [data-radix-scroll-area-viewport]',
        1250,
      ],
    ]
    for (const t of ['glass', 'liquid-glass']) {
      await theme(t)
      for (const [name, hash, sel, box, x] of places) {
        if (hash) await go(hash)
        else {
          await win.locator('[data-testid=player-queue-button]').click()
          await sleep(1200)
        }
        // Songs in Glass scrolls inside its card.
        const area = await win.evaluate(
          ([r, b]) => {
            const el = document
              .querySelector(`${b} ${r}`)
              ?.closest('[data-radix-scroll-area-viewport]')
            if (!el) return false
            for (const m of document.querySelectorAll('[data-lists-box]'))
              delete m.dataset.listsBox
            el.dataset.listsBox = ''
            el.scrollTop = 0
            const seen = { made: 0, gone: 0, stale: 0 }
            const isRow = (n) =>
              n.nodeType === 1 && (n.matches(r) || n.querySelector(r))
            new MutationObserver((l) => {
              for (const m of l) {
                for (const n of m.addedNodes) if (isRow(n)) seen.made++
                for (const n of m.removedNodes) if (isRow(n)) seen.gone++
                // A new address: the old picture must not show from here on.
                if (
                  m.type === 'attributes' &&
                  m.target.dataset.cover !== undefined &&
                  !m.target.complete &&
                  m.target.dataset.cover
                )
                  seen.stale++
              }
            }).observe(el, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['src'],
            })
            window.__lists = seen
            return true
          },
          [sel, box],
        )
        if (!check(`${t}, ${name}: found`, area)) continue
        await sleep(300)
        await win.evaluate(() =>
          Object.assign(window.__lists, { made: 0, gone: 0, stale: 0 }),
        )
        await scroll(6000, 2500, x)
        const { made, gone, stale } = await win.evaluate(() => window.__lists)
        // Albums loads 100 at a time: the last row of what is there isn't full.
        const most = name === 'Albums' ? 5 : 0
        check(
          `${t}, ${name}: 6 000 px down make and remove no row or card`,
          made <= most && gone <= most,
          `${made} made, ${gone} removed`,
        )
        await scroll(-3000, 2500, x)
        const back = await win.evaluate(() => window.__lists)
        check(
          `${t}, ${name}: nor do 3 000 px up`,
          back.made === made && back.gone === gone,
          `${back.made} made, ${back.gone} removed`,
        )
        check(
          `${t}, ${name}: no cover keeps the picture of the last record`,
          stale === 0 && back.stale === 0,
          back.stale,
        )
        if (!hash)
          await win.locator('[data-testid=player-queue-button]').click()
        await sleep(400)
      }
    }
    await go(`/library/playlists/${p10k.id}`, 3500)
    const n = async () => win.locator(ROW).count()
    const first = await n()
    await top(VP, 300_000)
    await sleep(600)
    const later = await n()
    check(
      'a playlist of 10 000 songs: at most 45 rows, at the top and in the middle',
      first > 10 && first <= 45 && later <= 45,
      `${first}, ${later}`,
    )
  })

  // ------------------------------------------------------------ right
  await group('right', async () => {
    const wants = songs300.map((x, i) => ({
      n: i + 1,
      title: x.title,
      cover: x.coverArt,
    }))
    const compare = (name, rows, pitch) => {
      const wrong = []
      const from = wants.findIndex(
        (w) => rows[0].text.startsWith(`${w.n} `) || rows[0].text === '',
      )
      rows.forEach((r, i) => {
        const w = wants[from + i]
        // The row under the pointer shows Play instead of its number.
        if (!w || !r.text.includes(w.title))
          wrong.push(`${i}: ${r.text} ≠ ${w?.n} ${w?.title}`)
        else if (picture(r.cover) !== picture(w.cover))
          wrong.push(`${w.n}: cover ${r.cover} ≠ ${w.cover}`)
        else if (!r.loaded || r.opacity < 0.99)
          wrong.push(`${w.n}: cover not there`)
        if (i && r.y - rows[i - 1].y !== pitch)
          wrong.push(`${w?.n}: ${r.y - rows[i - 1].y} px below the last`)
      })
      check(
        name,
        rows.length > 5 && from >= 0 && !wrong.length,
        wrong.slice(0, 3).join('; ') || `${rows.length} rows from ${from + 1}`,
      )
    }
    for (const t of ['glass', 'liquid-glass']) {
      await theme(t)
      await go(`/library/playlists/${p300.id}`)
      await win.mouse.move(760, 5)
      for (const [how, act] of [
        ['after a very fast scroll', () => scroll(9000, 12000)],
        [
          'after turning round',
          async () => {
            await scroll(2000, 4000)
            await scroll(-3500, 6000)
          },
        ],
        ['after a jump', () => top(VP, 12_345)],
        ['at the end', () => top(VP, 1e6)],
      ]) {
        await act()
        await win.mouse.move(760, 5)
        await sleep(1200)
        compare(
          `${t}, playlist ${how}: every row is right`,
          (await inView(ROW)).filter((r) => r.y > 60),
          56,
        )
      }
      await win.locator('[data-testid=player-queue-button]').click()
      await sleep(1200)
      const Q = 'aside [data-radix-scroll-area-viewport]'
      await scroll(8000, 9000, 1250)
      await win.mouse.move(400, 5)
      await sleep(1000)
      compare(
        `${t}, queue after a fast scroll: every row is right`,
        await inView('[data-row-index]', Q),
        64,
      )
      await win.locator('[data-testid=player-queue-button]').click()
      await sleep(600)
      // Albums: the same order as the server, no hole.
      await go('/library/albums?filter=alphabeticalByName', 2500)
      await top(VP, 0)
      await sleep(400)
      await scroll(3500, 9000)
      await win.mouse.move(760, 5)
      await sleep(1500)
      const cards = await inView('[data-grid-key]')
      const lines = [...new Set(cards.map((c) => c.y))].length
      const list = (
        await api('getAlbumList2', { type: 'alphabeticalByName', size: 200 })
      ).albumList2.album
      const at = list.findIndex((a) => cards[0]?.text.startsWith(a.name))
      const wrong = cards.filter(
        (c, i) =>
          !c.text.startsWith(list[at + i]?.name ?? '?') || c.opacity < 0.99,
      )
      check(
        `${t}, Albums after a fast scroll: every card is right and its cover is there`,
        cards.length === lines * 6 && at > 0 && !wrong.length,
        `${cards.length} cards from ${at + 1}${wrong[0] ? `, wrong: ${wrong[0].text}` : ''}`,
      )
    }
  })

  // ------------------------------------------------------------ keyboard
  await group('keyboard', async () => {
    await theme('glass')
    await go(`/library/playlists/${p300.id}`)
    await top(VP, 0)
    await scroll(1700, 3000)
    await win.mouse.move(760, 5)
    const start = await win.evaluate(
      ([r, b]) => {
        const v = document.querySelector(b).getBoundingClientRect()
        const row = [...document.querySelectorAll(r)]
          .filter((x) => x.getBoundingClientRect().top > v.top + 100)
          .sort(
            (a, b) =>
              a.getBoundingClientRect().top - b.getBoundingClientRect().top,
          )[0]
        row.querySelector('a').focus({ preventScroll: true })
        return row.getBoundingClientRect().top
      },
      [ROW, VP],
    )
    const ys = [start]
    for (let i = 0; i < 14; i++) {
      await win.keyboard.press('Tab')
      ys.push(
        await win.evaluate(
          (r) =>
            document.activeElement?.closest(r)?.getBoundingClientRect().top ??
            -1,
          ROW,
        ),
      )
    }
    const st = await win.evaluate(
      (b) => document.querySelector(b).scrollTop,
      VP,
    )
    check(
      'Tab goes down the rows in the order you see',
      ys.every(
        (y, i) => y > 0 && (!i || (y >= ys[i - 1] && y - ys[i - 1] <= 57)),
      ) && ys.at(-1) > ys[0] + 100,
      ys.map(Math.round).join(' '),
    )
    const order = await cdp.send('Accessibility.getFullAXTree')
    const numbers = order.nodes
      .filter((n) => n.role?.value === 'row')
      .map((n) => n.nodeId)
    check('screen readers get the rows', numbers.length > 10, numbers.length)
    // Far away: the row with the focus shows another song by now.
    await top(VP, st + 9000)
    await sleep(700)
    const left = await win.evaluate(
      (r) => document.activeElement?.closest(r) !== null,
      ROW,
    )
    check(
      'the keyboard doesn’t land on another song when its row scrolls away',
      !left,
    )
  })

  // ------------------------------------------------------------ table
  await group('table', async () => {
    await theme('glass')
    await go(`/library/albums/${album.id}`, 2500)
    const chosen = () =>
      win.evaluate(
        (r) =>
          [...document.querySelectorAll(`${r}[data-state=selected]`)]
            .map((x) => Number(x.innerText.match(/^\s*(\d+)/)?.[1] ?? 0))
            .sort((a, b) => a - b),
        ROW,
      )
    // By what it says: rows are not in the order of the document.
    const row = (n) =>
      win
        .locator(ROW)
        .filter({ has: win.locator(`text=/^${n}$/`) })
        .first()
    const press = async (n, o = {}) => {
      const b = await row(n).boundingBox()
      await win.keyboard[o.key ? 'down' : 'up'](o.key ?? 'Shift')
      await win.mouse.click(b.x + b.width * 0.6, b.y + 28, {
        button: o.button ?? 'left',
      })
      if (o.key) await win.keyboard.up(o.key)
      await win.mouse.move(760, 5)
      await sleep(200)
    }
    await press(2)
    check(
      'a click selects a row',
      (await chosen()).join() === '2',
      (await chosen()).join(),
    )
    await press(4, { key: 'Control' })
    check(
      'Ctrl and a click add one',
      (await chosen()).join() === '2,4',
      (await chosen()).join(),
    )
    await press(4, { key: 'Control' })
    check(
      'and take it away',
      (await chosen()).join() === '2',
      (await chosen()).join(),
    )
    await press(2)
    await press(5, { key: 'Shift' })
    check(
      'Shift and a click select up to there',
      (await chosen()).join() === '2,3,4,5',
      (await chosen()).join(),
    )
    const round = await win.evaluate((r) => {
      const sel = [
        ...document.querySelectorAll(`${r}[data-state=selected]`),
      ].sort(
        (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
      )
      return sel.map((x) => {
        const c = getComputedStyle(x)
        return `${c.borderTopLeftRadius}/${c.borderBottomLeftRadius}`
      })
    }, ROW)
    check(
      'selected neighbours are one block with round ends',
      round[0].split('/')[0] !== '0px' &&
        round[0].split('/')[1] === '0px' &&
        round[1] === '0px/0px' &&
        round.at(-1).split('/')[1] !== '0px',
      round.join(' '),
    )
    await press(3, { button: 'right' })
    await sleep(400)
    const menu = win.locator('[role=menu]').first()
    check(
      'a right-click on them opens the menu for all four',
      /4 /.test(await menu.innerText()),
      (await menu.innerText()).split('\n').at(-1),
    )
    await win.keyboard.press('Escape')
    await sleep(400)
    await win.keyboard.press('Escape')
    await sleep(300)
    check(
      'Esc selects nothing',
      (await chosen()).length === 0,
      (await chosen()).join(),
    )
    await win.keyboard.press('Control+a')
    await sleep(300)
    check(
      'Ctrl+A selects all',
      (await chosen()).length === (await win.locator(ROW).count()),
    )
    await win.keyboard.press('Escape')
    await sleep(300)
    await press(6, { button: 'right' })
    await sleep(400)
    check(
      'a right-click on another row selects that one',
      (await chosen()).join() === '6',
      (await chosen()).join(),
    )
    const inQueue = await win.evaluate(
      () => window.__cp.player.getState().songlist.currentList.length,
    )
    await win.locator('[role=menu] [role=menuitem]').nth(0).click()
    await sleep(500)
    const next = await win.evaluate(
      () => window.__cp.player.getState().songlist.currentList,
    )
    const six = (await api('getAlbum', { id: album.id })).album.song[5]
    check(
      '"Play next" in its menu adds that song',
      next.length === inQueue + 1 && next[1].id === six.id,
      next[1]?.title,
    )

    // The three dots. The menu of a song is long since 0.8.2: with the row
    // further up there is room for all of it below them.
    await press(6)
    await win.evaluate(() => {
      document.querySelector('#main-scroll-area #scroll-viewport').scrollTop =
        250
    })
    await sleep(300)
    const b = await row(3).boundingBox()
    await win.mouse.move(b.x + 400, b.y + 28)
    await sleep(300)
    const dots = await win.evaluate(
      ([r, y]) => {
        const el = [...document.querySelectorAll(r)].find(
          (x) => Math.abs(x.getBoundingClientRect().top - y) < 2,
        )
        const btn = el
          .querySelector('.lucide-ellipsis-vertical')
          .closest('button')
        btn.dataset.dots = ''
        const q = btn.getBoundingClientRect()
        return {
          x: q.x + q.width / 2,
          y: q.y + q.height / 2,
          right: q.right,
          bottom: q.bottom,
          name: btn.getAttribute('aria-label'),
          pop: btn.getAttribute('aria-haspopup'),
        }
      },
      [ROW, b.y],
    )
    check(
      'the dots have a name and say that they open a menu',
      Boolean(dots.name) && dots.pop === 'menu',
      `${dots.name}, ${dots.pop}`,
    )
    await win.mouse.click(dots.x, dots.y)
    await sleep(500)
    const place = await win.evaluate(() => {
      const m = document.querySelector('[role=menu]')?.getBoundingClientRect()
      const d = document.querySelector('[data-dots]')
      return (
        m && {
          right: m.right,
          top: m.top,
          state: d.dataset.state,
          open: d.getAttribute('aria-expanded'),
        }
      )
    })
    check(
      'they open it below them, and stay lit',
      place &&
        Math.abs(place.right - dots.right) < 2 &&
        Math.abs(place.top - dots.bottom) < 12 &&
        place.state === 'open' &&
        place.open === 'true',
      JSON.stringify(place),
    )
    check(
      'they select no row',
      (await chosen()).join() === '6',
      (await chosen()).join(),
    )
    await win.keyboard.press('Escape')
    await sleep(500)
    check(
      'Esc closes it and gives the keyboard back to them',
      await win.evaluate(
        () =>
          document.activeElement?.dataset.dots !== undefined &&
          document.activeElement.dataset.state === 'closed' &&
          !document.querySelector('[role=menu]'),
      ),
    )
    await win.keyboard.press('ArrowDown')
    await sleep(500)
    check(
      'the arrow key opens it, too, on its first entry',
      await win.evaluate(
        () => document.activeElement?.getAttribute('role') === 'menuitem',
      ),
    )
    await win.keyboard.press('Escape')
    await sleep(300)
    await win.keyboard.press('Enter')
    await sleep(500)
    check(
      'and so does Enter',
      await win.evaluate(() => document.querySelector('[role=menu]') !== null),
    )
    await win.keyboard.press('Escape')
    await sleep(400)

    // Playing from a row.
    await win.keyboard.press('Escape')
    const third = (await api('getAlbum', { id: album.id })).album.song[2]
    await win.mouse.move(b.x + 28, b.y + 28)
    await sleep(300)
    await win.mouse.click(b.x + 28, b.y + 28)
    await sleep(900)
    const now = () =>
      win.evaluate(() => {
        const p = window.__cp.player.getState()
        return {
          id: p.songlist.currentSong.id,
          on: p.playerState.isPlaying,
          n: p.songlist.currentList.length,
          at: p.songlist.currentSongIndex,
        }
      })
    let p = await now()
    check(
      'Play in a row plays the album from there',
      p.id === third.id && p.on && p.at === 2,
      JSON.stringify(p),
    )
    const active = await win.evaluate(
      (r) =>
        [...document.querySelectorAll(r)]
          .filter((x) => x.classList.contains('row-active'))
          .map((x) => x.querySelector('.eq-bar') !== null)
          .join(),
      ROW,
    )
    check('its row is lit and has the bars', active === 'true', active)
    await win.mouse.move(b.x + 200, b.y + 28)
    await sleep(200)
    await win.mouse.click(b.x + 28, b.y + 28)
    await sleep(500)
    p = await now()
    check('Pause in the row pauses', !p.on && p.id === third.id)
    const b5 = await row(5).boundingBox()
    await win.mouse.dblclick(b5.x + 500, b5.y + 28)
    await sleep(900)
    p = await now()
    check('a double click plays, too', p.on && p.at === 4, JSON.stringify(p))
    await win.evaluate(() =>
      window.__cp.player.getState().actions.setPlayingState(false),
    )

    // Order, on the album page: by title, up, down, back.
    const titles = async () =>
      (await inView(ROW)).map((r) => r.text.replace(/^\d+ /, '')).slice(0, 8)
    const before = await titles()
    const head = win
      .locator('[role=columnheader]')
      .filter({ hasText: 'Title' })
      .getByRole('button')
    await head.click()
    await win.mouse.move(760, 5)
    await sleep(400)
    const names = (await api('getAlbum', { id: album.id })).album.song.map(
      (x) => x.title,
    )
    const up = [...names].sort((a, c) => a.localeCompare(c))
    const has = (rows, want) =>
      rows.length > 3 && rows.every((r, i) => r.includes(want[i]))
    check(
      'a click on "Title" orders by title',
      has(await titles(), up),
      (await titles())[0],
    )
    const b1 = await win
      .locator(ROW)
      .filter({ hasText: up[0] })
      .first()
      .boundingBox()
    await win.mouse.dblclick(b1.x + 500, b1.y + 28)
    await sleep(800)
    p = await now()
    check(
      'playing from there still plays the album’s own order',
      p.at === names.indexOf(up[0]) ||
        names.filter((x) => x === up[0]).length > 1,
      JSON.stringify(p),
    )
    await win.evaluate(() =>
      window.__cp.player.getState().actions.setPlayingState(false),
    )
    await head.click()
    await win.mouse.move(760, 5)
    await sleep(400)
    check(
      'again: the other way round',
      has(await titles(), [...up].reverse()),
      (await titles())[0],
    )
    await head.click()
    await win.mouse.move(760, 5)
    await sleep(400)
    check(
      'once more: the album’s order',
      (await titles()).join() === before.join(),
    )

    // Discs.
    await go(`/library/albums/${discs.id}`, 2500)
    const lines = await win.evaluate(
      (b) =>
        [
          ...document.querySelectorAll(
            `${b} [data-testid=data-table] [role=row]`,
          ),
        ]
          .map((x) => ({
            y: x.getBoundingClientRect().top,
            h: x.offsetHeight,
            t: x.innerText.replace(/\s+/g, ' '),
          }))
          .sort((a, c) => a.y - c.y),
      VP,
    )
    const discAt = lines
      .map((l, i) => (/^Disc/i.test(l.t) ? i : -1))
      .filter((i) => i >= 0)
    check(
      'an album of three discs has a title above each',
      discAt.join() === '1,10,19' && lines.slice(1).every((l) => l.h === 56),
      `${discAt.join()} of ${lines.length}`,
    )

    // Pages and search.
    await go('/library/genres', 1500)
    await go('/library/playlists', 2500)
    const count = () => win.locator(ROW).count()
    const all = (await api('getPlaylists')).playlists.playlist.length
    check(
      'playlists come in pages of ten',
      (await count()) === Math.min(10, all),
      `${await count()} of ${all}`,
    )
    await win.getByTestId('table-search').locator('input').fill('300')
    await sleep(500)
    check(
      'the search leaves the ones it finds',
      (await count()) === 1,
      await count(),
    )
    await win
      .getByTestId('table-search')
      .locator('input')
      .fill('nothing like this')
    await sleep(500)
    check(
      'or says that there is none',
      (await count()) === 0 &&
        (await win.locator('[data-testid=data-table]').innerText()).length > 20,
    )
    await win.getByTestId('table-search').locator('button').click()
    await sleep(500)
    check('its ✕ brings them back', (await count()) === Math.min(10, all))
    await win
      .locator(ROW)
      .first()
      .click({ button: 'right', position: { x: 500, y: 28 } })
    await sleep(500)
    check(
      'a playlist’s row has its own menu',
      (await win.locator('[role=menu] [role=menuitem]').count()) > 3,
    )
    await win.keyboard.press('Escape')
    await sleep(300)
  })

  // ------------------------------------------------------------ Shift and a click
  // Everything between the two rows *as you see them*, also in a table that is
  // ordered by a column or searched (0.8.2; until 0.8.1 it took the songs
  // between them in the page's own order).
  await group('range', async () => {
    await theme('glass')
    await go(`/library/playlists/${p300.id}`)
    await top(VP, 0)
    await sleep(400)
    const seen = () =>
      win.evaluate(
        ([r, b]) => {
          const v = document.querySelector(b).getBoundingClientRect()
          return [...document.querySelectorAll(r)]
            .map((el) => ({ n: Number(el.dataset.place) + 1, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.bottom > v.top + 1 && r.top < v.bottom - 1)
            .sort((x, y) => x.r.top - y.r.top)
            .map((x) => x.n)
        },
        [ROW, VP],
      )
    const chosen = () =>
      win.evaluate(
        (r) =>
          [...document.querySelectorAll(`${r}[data-state=selected]`)]
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
            .map((x) => Number(x.dataset.place) + 1),
        ROW,
      )
    /** The n-th row on screen, from 0. */
    const press = async (n, key) => {
      const r = (await inView(ROW))[n]
      if (key) await win.keyboard.down(key)
      await win.mouse.click(700, r.y + 28)
      if (key) await win.keyboard.up(key)
      await win.mouse.move(760, 5)
      await sleep(200)
    }
    const both = async (name) => {
      const rows = await seen()
      await press(1)
      await press(4, 'Shift')
      let got = await chosen()
      check(`${name}: Shift and a click further down`, got.join() === rows.slice(1, 5).join(), `${got.join()}; on screen ${rows.slice(1, 5).join()}`)
      await press(4)
      await press(2, 'Shift')
      got = await chosen()
      check(`${name}: and further up`, got.join() === rows.slice(2, 5).join(), `${got.join()}; on screen ${rows.slice(2, 5).join()}`)
      await win.keyboard.press('Escape')
      await sleep(200)
    }
    await both('the playlist’s order')
    const title = win
      .locator('[role=columnheader]')
      .filter({ hasText: 'Title' })
      .getByRole('button')
    for (const how of ['by title', 'by title, backwards']) {
      await title.click()
      await win.mouse.move(760, 5)
      await sleep(400)
      const rows = await seen()
      check(`${how}: another order than the playlist’s`, rows.slice(1, 6).some((n, i) => i && n !== rows[i] + 1), rows.slice(0, 6).join())
      await both(how)
    }
    // The first row is gone from the table by the time of the second click.
    await press(1)
    const gone = (await chosen())[0]
    await win.locator('#main-scroll-area button:has(.lucide-search)').first().click()
    await sleep(500)
    const other = songs300.findLast((x) => !songs300[gone - 1].title.includes(x.title.split(' ')[0]))
    const word = other.title.split(' ')[0]
    await win.getByTestId('table-search').locator('input').fill(word)
    await sleep(500)
    const found = await seen()
    check('a search leaves some rows', found.length > 5 && !found.includes(gone), `${word}: ${found.length}`)
    await press(2, 'Shift')
    check('Shift and a click when the first row isn’t there: only this one', (await chosen()).join() === String(found[2]), (await chosen()).join())
    await both('searched')
    await win.getByTestId('table-search').locator('button').click()
    await sleep(300)
  })

  // ------------------------------------------------------------ tooltips, hearts
  await group('tips', async () => {
    await theme('glass')
    await go(`/library/playlists/${p300.id}`)
    await top(VP, 0)
    await scroll(2300, 3000)
    const target = await win.evaluate(
      ([r, b]) => {
        const v = document.querySelector(b).getBoundingClientRect()
        const rows = [...document.querySelectorAll(r)]
          .filter((x) => x.getBoundingClientRect().top > v.top + 150)
          .sort(
            (a, c) =>
              a.getBoundingClientRect().top - c.getBoundingClientRect().top,
          )
        return rows.slice(0, 2).map((x) => {
          const t = x.querySelector('span.font-medium')
          const q = t.getBoundingClientRect()
          return { text: t.innerText, x: q.x + 12, y: q.y + 8 }
        })
      },
      [ROW, VP],
    )
    const tip = () =>
      win.evaluate(() =>
        [...document.querySelectorAll('[role=tooltip]')]
          .map((x) => x.innerText)
          .join('|'),
      )
    await win.mouse.move(target[0].x - 3, target[0].y)
    await win.mouse.move(target[0].x, target[0].y)
    await sleep(500)
    const early = await tip()
    await sleep(900)
    check(
      'a title’s tooltip comes after a second, with that title',
      !early && (await tip()) === target[0].text,
      `${early || 'nothing'}, then ${await tip()}`,
    )
    await win.mouse.move(target[1].x, target[1].y)
    await win.mouse.move(target[1].x + 2, target[1].y)
    await sleep(400)
    const between = await tip()
    await sleep(1000)
    check(
      'the next row’s takes its turn',
      !between && (await tip()) === target[1].text,
      `${between || 'nothing'}, then ${await tip()}`,
    )
    // As a hand does it, in many steps: the tooltip stays while the pointer is
    // on its way to it, and only another step says that it went elsewhere.
    await win.mouse.move(700, 9, { steps: 12 })
    await sleep(60)
    await win.mouse.move(760, 5, { steps: 4 })
    await sleep(400)
    // It fades; on a busy machine that takes longer than the 400 ms above.
    for (let i = 0; i < 16 && (await tip()); i++) await sleep(100)
    check('it goes when the pointer leaves', !(await tip()), await tip())

    // A heart, on a song that is in view now.
    const song = songs300.find((x) => x.title === target[0].text && !x.starred)
    if (song) {
      const box = await win
        .locator(ROW)
        .filter({ hasText: target[0].text })
        .first()
        .boundingBox()
      await win.mouse.move(box.x + 500, box.y + 28)
      await sleep(200)
      const heart = await win.evaluate(
        ([r, y]) => {
          const el = [...document.querySelectorAll(r)].find(
            (x) => Math.abs(x.getBoundingClientRect().top - y) < 2,
          )
          const q = el
            .querySelector('.lucide-heart')
            .closest('button')
            .getBoundingClientRect()
          return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
        },
        [ROW, box.y],
      )
      await win.mouse.click(heart.x, heart.y)
      await sleep(900)
      const red = () =>
        win.evaluate(
          (r) =>
            [...document.querySelectorAll(r)]
              .filter((x) => x.querySelector('.lucide-heart.fill-red-500'))
              .map((x) => x.querySelector('span.font-medium').innerText)
              .join('|'),
          ROW,
        )
      const lit = await red()
      const saved = (await api('getSong', { id: song.id })).song.starred
      check(
        'the heart marks its own song, here and on the server',
        lit.split('|').includes(song.title) && Boolean(saved),
        lit,
      )
      await scroll(3000, 6000)
      await win.mouse.move(760, 5)
      await sleep(300)
      const others = songs300.filter((x) => x.starred).map((x) => x.title)
      const now = (await red()).split('|').filter(Boolean)
      check(
        'rows that take over don’t keep it',
        now.every((x) => others.includes(x)),
        now.join() || 'none',
      )
      await api('unstar', { id: song.id })
    } else check('a song without a heart was found', false)
  })

  // ------------------------------------------------------------ scrollbar
  await group('scrollbar', async () => {
    for (const t of ['glass', 'liquid-glass']) {
      await theme(t)
      await go(`/library/playlists/${p300.id}`)
      await win.mouse.move(700, 480)
      await sleep(400)
      const look = () =>
        win.evaluate((b) => {
          const v = document.querySelector(b)
          const bar = document.querySelector(
            '#main-scroll-area > [data-orientation=vertical]',
          )
          const th = bar?.firstElementChild
          if (!th) return null
          const a = bar.getBoundingClientRect()
          const q = th.getBoundingClientRect()
          return {
            top: v.scrollTop,
            most: v.scrollHeight - v.offsetHeight,
            bar: a.top,
            h: a.height,
            thumb: q.top - a.top - 1,
            length: q.height,
            x: a.x + a.width / 2,
            view: v.offsetHeight,
            all: v.scrollHeight,
          }
        }, VP)
      const right = (l) =>
        l &&
        Math.abs(l.thumb - (l.top / l.most) * (l.h - 2 - l.length)) < 1.5 &&
        Math.abs(l.length - Math.max(18, ((l.h - 2) * l.view) / l.all)) < 1.5
      const say = (l) =>
        l &&
        `thumb at ${l.thumb.toFixed(1)} of ${(l.h - 2 - l.length).toFixed(1)}, scrolled ${((l.top / l.most) * 100).toFixed(1)} %`
      await top(VP, 0)
      await sleep(300)
      const a = await look()
      await top(VP, 5000)
      await sleep(300)
      const b = await look()
      check(
        `${t}: the thumb is as long and where it should be`,
        right(a) && right(b) && b.thumb > a.thumb + 20,
        `${say(a)}; ${say(b)}`,
      )
      await win.mouse.move(b.x, b.bar + 1 + b.thumb + b.length / 2)
      await win.mouse.down()
      await win.mouse.move(b.x, b.bar + 1 + b.thumb + b.length / 2 + 100, {
        steps: 5,
      })
      await sleep(250)
      const c = await look()
      await win.mouse.up()
      check(
        `${t}: it can be dragged`,
        right(c) && Math.abs(c.thumb - b.thumb - 100) < 2,
        say(c),
      )
      await win.mouse.click(c.x, c.bar + 60)
      await sleep(300)
      const d = await look()
      check(
        `${t}: a press on the bar goes there`,
        right(d) && Math.abs(d.thumb + d.length / 2 - 59) < 3,
        say(d),
      )
      await win.mouse.move(d.x, d.bar + 200)
      await win.mouse.wheel(0, 300)
      await sleep(400)
      const e = await look()
      check(
        `${t}: the wheel turns over it, too`,
        Math.abs(e.top - d.top - 300) < 2,
        `${Math.round(e.top - d.top)} px`,
      )
      await win.mouse.move(700, 480)
      await scroll(1500, 2500, 700)
      const f = await look()
      check(`${t}: and it follows the scroll of the list`, right(f), say(f))
      await win.emulateMedia({ reducedMotion: 'reduce' })
      await sleep(300)
      const g = await look()
      check(`${t}: also with "reduce motion"`, right(g), say(g))
      await win.emulateMedia({ reducedMotion: null })
    }
  })
  check(
    'no error on the way',
    s.errors.length === 0,
    s.errors.slice(0, 2).join(' | '),
  )
} finally {
  await s.close()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
