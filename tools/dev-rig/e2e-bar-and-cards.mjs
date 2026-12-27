// What the Cypress component tests used to describe and no other script
// looked at (0.8.1): the empty player bar, which buttons are off with one song
// and at the ends of the queue, the play button and the links of a card, the
// title of a row on Home and its "see more", the big picture on Home.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-bar-and-cards.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (await api('search3', { query: 'Perf Song', songCount: 3 })).searchResult3.song
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-bar-cards'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const go = async (h, ms = 2500) => {
  await win.evaluate((v) => (window.location.hash = v), h)
  await sleep(ms)
}
/** Which of the bar's buttons can be pressed. */
const bar = () =>
  win.evaluate(() =>
    Object.fromEntries(
      ['shuffle', 'prev', 'next', 'loop'].map((n) => [n, !document.querySelector(`[data-testid=player-button-${n}]`).disabled]).concat([
        ['play', !document.querySelector('[data-testid=player-button-play], [data-testid=player-button-pause]').disabled],
        ['like', !document.querySelector('[data-testid=player-like-button]').disabled],
        ['queue', !document.querySelector('[data-testid=player-queue-button]').disabled],
      ]),
    ),
  )
const queue = (list, i) =>
  win.evaluate(
    ([l, n]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, n)
      a.setPlayingState(false)
    },
    [list, i],
  )
const on = (b) => Object.keys(b).filter((k) => b[k]).sort().join(' ')
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  check('nothing played yet: the bar says so', (await win.locator('[data-testid=song-no-playing-label]').textContent()) === 'No song playing' && (await win.locator('[data-testid=song-no-playing-icon]').count()) === 1)
  check('nothing played yet: no button can be pressed', on(await bar()) === '', on(await bar()))
  await queue(songs.slice(0, 1), 0)
  await sleep(500)
  check('one song: no shuffle, previous or next', on(await bar()) === 'like loop play queue', on(await bar()))
  await queue(songs, 0)
  await sleep(500)
  check('the first of three: no previous', on(await bar()) === 'like loop next play queue shuffle', on(await bar()))
  await queue(songs, 2)
  await sleep(500)
  check('the last of three: no next, no shuffle', on(await bar()) === 'like loop play prev queue', on(await bar()))
  await win.click('[data-testid=player-button-loop]')
  await sleep(300)
  check('"repeat all": next goes to the first', on(await bar()) === 'like loop next play prev queue', on(await bar()))
  const info = await win.evaluate(() => {
    const a = document.querySelector('[data-testid=track-title]').closest('a')
    const artist = document.querySelector('[data-testid=track-artist-url]')
    return { title: a.textContent, album: a.getAttribute('href'), artist: artist?.getAttribute('href') }
  })
  check('the title leads to its album, the artist to the artist', info.title === songs[2].title && info.album.endsWith(songs[2].albumId) && info.artist.endsWith(songs[2].artistId), JSON.stringify(info))

  await go('/library/albums', 3500)
  const card = await win.evaluate(() => {
    const c = [...document.querySelectorAll('#main-scroll-area [data-testid=card-image-link]')].find((e) => {
      const r = e.getBoundingClientRect()
      return r.top > 150 && r.bottom < 760
    })
    const all = c.closest('[data-index], .cp-frame, li, article') ?? c.parentElement.parentElement
    const r = c.getBoundingClientRect()
    return {
      href: c.getAttribute('href'),
      title: all.querySelector('[data-testid=card-title-link]')?.getAttribute('href'),
      artist: all.querySelector('[data-testid=card-subtitle-link]')?.getAttribute('href'),
      at: [r.x + r.width / 2, r.y + r.height / 2],
    }
  })
  check('a card: picture and title lead to the album, the line below to the artist', card.href === card.title && /albums\//.test(card.href) && /artists\//.test(card.artist), JSON.stringify(card))
  const id = card.href.split('/').pop()
  await win.mouse.move(...card.at, { steps: 5 })
  await sleep(700)
  const play = await win.evaluate(([x, y]) => {
    const b = document.elementsFromPoint(x, y).map((e) => e.closest('[data-testid=card-play-button]')).find(Boolean)
    const near = b ?? [...document.querySelectorAll('[data-testid=card-play-button]')].find((e) => {
      const r = e.getBoundingClientRect()
      return Math.abs(r.x - x) < 160 && Math.abs(r.y - y) < 160
    })
    const r = near.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, card.at)
  await win.mouse.click(...play)
  await sleep(1800)
  const now = await win.evaluate(() => {
    const p = window.__cp.player.getState()
    return { album: p.songlist.currentSong.albumId, playing: p.playerState.isPlaying, hash: location.hash }
  })
  check('its play button plays the album and stays on the page', now.album === id && now.playing && now.hash.split('?')[0] === '#/library/albums', JSON.stringify(now))

  await go('/', 3500)
  const home = await win.evaluate(() => ({
    titles: [...document.querySelectorAll('[data-testid=preview-list-title]')].map((e) => e.textContent.trim()),
    more: [...document.querySelectorAll('[data-testid=preview-list-show-more]')].map((e) => e.getAttribute('href')),
    first: document.querySelectorAll('[data-testid=preview-list-carousel-item-0] [data-testid=card-image-link]').length,
  }))
  check('Home: every row has a title and albums, "see more" leads into the library', home.titles.length > 1 && home.titles.every(Boolean) && home.first === home.titles.length && home.more.length > 0 && home.more.every((h) => h.includes('/library/')), JSON.stringify(home))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${String(e.stack).slice(0, 400)}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
