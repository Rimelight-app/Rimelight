// 0.8.0 (part F): how much of the page the browser works on when something
// opens. Counted, not timed, so it says the same on every computer.
//
// A value that every element inherits, changed on <html> or <body>, or a
// selector that could match anything, makes the browser style the whole page
// again: 20 to 60 ms on a slow computer, right when something is to move. Up
// to 0.7.5 that happened three times when the fullscreen player opened, once
// or twice for every menu and dialog, and at every new song.
//
//   whole   style passes over more than half of the page's elements must not
//           happen when these open or close: the fullscreen player, Settings,
//           a menu; nor at a new song; nor a second time when a page opens
//   under   what lies under an open menu can't be clicked: the first click
//           only closes it
//   moving  what the pointer sets off on a card, on the large cards of Home and
//           on the player bar's cover, and the bars of Statistics, change only
//           their opacity and place; the browser paints and lays out nothing
//   later   in the fullscreen player the page behind it is not drawn, and it
//           is there again at once
//
// Usage: node e2e-work.mjs   REPORT_ONLY=1 for a baseline of an older build
import path from 'node:path'
import { api, findAlbum, go, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}

// Something for Statistics to show: listens, a different number of each.
const heard = (await api('search3', { query: 'Fault', songCount: 6, albumCount: 0, artistCount: 0 })).searchResult3.song
for (const [i, song] of heard.entries())
  for (let n = 0; n <= i * 2; n++) await api('scrobble', { id: song.id, submission: 'true' })

const s = await launch({
  userData: path.join(RIG, 'userdata-work'),
  fresh: true,
  size: [1440, 900],
})
const { win, cdp } = s
const until = async (fn, arg, ms = 8000) => {
  await win.waitForFunction(fn, arg, { timeout: ms }).catch(() => undefined)
}

/** The style passes the browser makes while `act` runs and shortly after. */
async function passes(act, ms = 1500) {
  const events = []
  const collect = (e) => events.push(...e.value)
  cdp.on('Tracing.dataCollected', collect)
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline',
    transferMode: 'ReportEvents',
  })
  await sleep(100)
  const before = await win.evaluate(() => document.querySelectorAll('body *').length)
  await act()
  await sleep(ms)
  const after = await win.evaluate(() => document.querySelectorAll('body *').length)
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', collect)
  const counts = events
    .filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X')
    .map((e) => e.args.elementCount ?? 0)
  const page = Math.min(before, after)
  return {
    page,
    biggest: Math.max(0, ...counts),
    whole: counts.filter((n) => n > page / 2).length,
  }
}
const none = async (name, act, { allowed = 0, ms } = {}) => {
  const r = await passes(act, ms)
  check(
    `${name}: ${allowed ? 'the page is styled once' : 'the page is not styled again'}`,
    r.whole <= allowed && r.page > 300,
    `${r.whole} whole-page passes, the biggest ${r.biggest} of ${r.page} elements`,
  )
}

try {
  // Two albums, two covers.
  const first = async (name) => (await api('getAlbum', { id: (await findAlbum(name)).id })).album.song[0]
  const songs = [await first('Fault Test'), await first('Three Hours')]
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate(
      ([t, list]) => {
        window.__cp.app.getState().update.setOpenDialog(false)
        window.__cp.theme.getState().setTheme(t)
        const a = window.__cp.player.getState().actions
        a.setSongList(list, 0)
        a.setPlayingState(false)
      },
      [theme, songs],
    )
    await go(win, '/library/albums', 3500)
    const click = (id) => () => win.locator(`[data-testid=${id}]`).first().click()

    // Everything once before counting: code and fonts arrive the first time.
    await click('track-fullscreen-button')()
    await sleep(1500)
    await win.keyboard.press('Escape')
    await sleep(1200)

    await none(`${theme}: fullscreen opens`, click('track-fullscreen-button'), { ms: 2000 })
    const behind = await win.evaluate(() => {
      const area = document.querySelector('#main-scroll-area')
      return area?.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) &&
        document.querySelector('#main-scroll-area a[href*="/library/albums/"]')?.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })
    })
    check(`${theme}: the page behind the fullscreen player is not drawn`, behind === false, `${behind}`)
    await none(`${theme}: fullscreen closes`, () => win.keyboard.press('Escape'), { ms: 2000 })
    const back = await win.evaluate(
      () => document.querySelector('#main-scroll-area a[href*="/library/albums/"]')?.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true }),
    )
    check(`${theme}: the page is there again`, back === true, `${back}`)

    const settings = () => win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
    await settings()
    await until(() => document.querySelector('[role=dialog]'))
    await sleep(800)
    await win.keyboard.press('Escape')
    await sleep(900)
    await none(`${theme}: Settings opens`, settings)
    await none(`${theme}: Settings closes`, () => win.keyboard.press('Escape'))

    // Another cover, so everything that takes its colour changes.
    const at = () => win.evaluate(() => window.__cp.player.getState().songlist.currentSong?.id)
    const was = await at()
    await none(`${theme}: a new song`, () => win.evaluate(() => window.__cp.player.getState().actions.playNextSong()), { ms: 3500 })
    check(`${theme}: it is another song with another cover`, (await at()) !== was && songs[0].coverArt !== songs[1].coverArt)
    await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))

    // A page opened again: its cover's colour is known and must not cost a
    // second pass over it.
    const p300 = (await api('getPlaylists')).playlists.playlist.find((p) => p.name === 'Playlist 300')
    await go(win, `/library/playlists/${p300.id}`, 3000)
    await go(win, '/library/albums', 2500)
    await none(
      `${theme}: a playlist opens`,
      () => win.evaluate((h) => { window.location.hash = h }, `/library/playlists/${p300.id}`),
      { allowed: 1, ms: 2500 },
    )

    // The two kinds of menu, on a table's row. While the one behind the three
    // dots is open the page is switched off: a click on a link beside it only
    // closes the menu. (The right-click menu lets that click through, as in
    // every version before.)
    // (Up to 0.7.5 rows had no number: this part can't be compared.)
    if (reportOnly && !(await win.$('#main-scroll-area [data-row-index="3"]'))) continue
    const place = await win.evaluate(() => {
      const row = document.querySelector('#main-scroll-area [data-row-index="3"]').getBoundingClientRect()
      const dots = document.querySelector('#main-scroll-area [data-row-index="3"] [data-act=more]').getBoundingClientRect()
      const link = document.querySelector('a[href="#/library/songs"]').getBoundingClientRect()
      const middle = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
      return { row: middle(row), dots: middle(dots), link: middle(link) }
    })
    const hash = () => win.evaluate(() => window.location.hash)
    const menu = () => win.evaluate(() => Boolean(document.querySelector('[role=menu]')))
    for (const kind of ['right-click menu', 'three dots menu']) {
      const open = () =>
        kind === 'three dots menu'
          ? win.mouse.click(place.dots.x, place.dots.y)
          : win.mouse.click(place.row.x, place.row.y, { button: 'right' })
      await win.mouse.move(place.row.x, place.row.y, { steps: 3 })
      await sleep(300)
      await open()
      await until(() => document.querySelector('[role=menu]'))
      await sleep(500)
      await win.keyboard.press('Escape')
      await sleep(700)
      await none(`${theme}: the ${kind} opens`, open)
      check(`${theme}: the ${kind} is open`, await menu())
      if (kind !== 'three dots menu') {
        await none(`${theme}: the ${kind} closes`, () => win.keyboard.press('Escape'))
        continue
      }
      const was = await hash()
      await none(`${theme}: the ${kind} closes`, () => win.mouse.click(place.link.x, place.link.y))
      check(
        `${theme}: a click beside the ${kind} closes it and nothing else`,
        !(await menu()) && (await hash()) === was,
        `${was} → ${await hash()}`,
      )
    }
    await win.mouse.click(place.link.x, place.link.y)
    await sleep(1200)
    check(`${theme}: the next click works again`, (await hash()).startsWith('#/library/songs'), await hash())
  }

  // ------------------------------------------------------------ moving
  const CHEAP = ['opacity', 'transform', 'translate', 'scale']
  /** What animates 60 ms after `act`, but for a letter's or icon's colour. */
  const moving = async (act) => {
    await act()
    await sleep(60)
    return win.evaluate(() =>
      document.getAnimations().map((a) => {
        const el = a.effect?.target
        const what = a.transitionProperty ?? a.effect?.getKeyframes?.().flatMap((k) => Object.keys(k)).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join() ?? ''
        return { what, on: `${el?.tagName} ${a.effect?.pseudoElement ?? ''} ${String(el?.className).slice(0, 40)}` }
      }),
    )
  }
  const only = async (name, act) => {
    const all = await moving(act)
    const other = all.filter((a) => a.what.split(',').some((w) => !CHEAP.includes(w)))
    check(`${name}: only opacity and place change`, all.length > 0 && !other.length, other.length ? other.map((a) => `${a.what} on ${a.on}`).slice(0, 4).join('; ') : `${all.length} animations`)
    await sleep(900)
  }
  await go(win, '/library/albums', 2500)
  const over = async (selector) => {
    const b = await win.locator(selector).first().boundingBox()
    // Into the middle, not onto a button in a corner.
    await win.mouse.move(b.x + b.width / 2, b.y + b.height / 3)
  }
  await win.mouse.move(700, 60)
  await sleep(600)
  await only('a card under the pointer', () => over('#main-scroll-area [data-testid=card-image]'))
  await only('the pointer leaves it', () => win.mouse.move(700, 60))
  await only('the player bar’s cover under the pointer', () => over('.cp-player-cover'))
  await win.mouse.move(700, 60)
  await go(win, '/', 2500)
  await only('a large card of Home under the pointer', () => over('[data-testid=header-image-container]'))
  await win.mouse.move(700, 60)
  await go(win, '/stats', 3500)
  // They move when Refresh brings other numbers: what may move, and that each
  // is as long as its number says.
  const bars = await win.evaluate(() =>
    [...document.querySelectorAll('li[title] .h-1\\.5 > div')].slice(0, 40).map((b) => {
      const track = b.parentElement.getBoundingClientRect()
      const list = b.closest('ul')
      const number = (li) => Number(li.querySelector('.tabular-nums').textContent.replace(/[^0-9.]/g, ''))
      const most = Math.max(...[...list.children].map(number))
      const wants = Math.max(0.02, number(b.closest('li')) / most)
      return {
        moves: getComputedStyle(b).transitionProperty,
        off: Math.abs((b.getBoundingClientRect().right - track.left) / track.width - wants),
        cut: getComputedStyle(b.parentElement).overflow,
      }
    }),
  )
  check(
    'the bars of Statistics change only their place, and are as long as their numbers',
    bars.length >= 3 && bars.every((b) => b.moves === 'transform' && b.off < 0.06 && b.cut === 'hidden'),
    `${bars.length} bars, ${JSON.stringify(bars.find((b) => b.moves !== 'transform' || b.off >= 0.06) ?? bars[0])}`,
  )
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
