// The mini player at every size (0.8.1): from 200x64 to 700x700 in small
// steps, in both themes, with and without its extras, nothing is cut off,
// squeezed or covered, and each size has the layout and the parts that belong
// to it. The page is stretched inside one large window, so container queries
// alone answer, as they do while somebody drags an edge.
// Usage (from tools/dev-rig): perf/xrun.sh node mini-layout.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'
import { openMini, resizeMini } from './lib/mini.mjs'

let failed = 0
const check = (name, bad, more = '') => {
  console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${name}${more ? `  (${more})` : ''}`)
  for (const b of bad.slice(0, 8)) console.log(`      ${b}`)
  if (bad.length > 8) console.log(`      … and ${bad.length - 8} more`)
  if (bad.length) failed++
}

const album = (await api('search3', { query: 'Neon Tides', songCount: 0, artistCount: 0 })).searchResult3.album[0]
const songs = (await api('getAlbum', { id: album.id })).album.song
const s = await launch({ size: [1300, 820], userData: path.join(RIG, 'userdata-mini-layout'), fresh: true })
try {
  await s.win.evaluate((l) => window.__cp.player.getState().actions.setSongList(l, 0), songs)
  await sleep(1500)
  const mini = await openMini(s)
  await resizeMini(s, 730, 730)
  await s.win.evaluate(() => {
    const p = window.__cp.player.getState()
    if (p.playerState.isPlaying) p.actions.togglePlayPause()
  })
  await sleep(600)

  /** A state as the main window would send it. */
  const put = async (change, look = {}, abilities = null) => {
    const state = {
      song: { id: 'x', title: 'Harbour Lights', artist: 'Mira Vale', cover: album.coverArt },
      playing: true,
      duration: 3754,
      clock: { at: Date.now(), from: 1800, rate: 0, adjust: 0, adjustMs: 0 },
      canSeek: true,
      liked: false,
      shuffle: true,
      canShuffle: true,
      repeat: 0,
      hasPrev: true,
      hasNext: true,
      volume: 65,
      volumeFixed: false,
      lyrics: [{ time: 0, text: 'The line that is being sung right now, and it is a long one' }],
      next: [1, 2, 3].map((i) => ({ index: i, key: `k${i}`, title: `Slow Weather for Long Drives ${i}`, artist: 'The Paper Kites Club', cover: album.coverArt })),
      settings: { keepOnTop: true, minimizeMain: true, lyrics: true, nextSongs: true, wheelVolume: true, snap: true, allWorkspaces: true },
      ...change,
      look: { theme: 'glass', backdrop: 'normal', reduceEffects: false, ...look },
    }
    await s.app.evaluate(({ BrowserWindow }, messages) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /mini\.html/.test(x.webContents.getURL()))
      for (const m of messages) w.webContents.send('mini', m)
    }, [{ state }, { abilities: { onTop: true, snap: true, workspaces: true, ownDrag: true, ownResize: false, corners: 8, ...abilities } }])
    await sleep(500)
  }

  /** Every size; what is wrong with it. `seen`: which layouts were there. */
  const measure = (sizes, has) =>
    mini.evaluate(([sizes, has]) => {
      const root = document.querySelector('.mini')
      const style = document.createElement('style')
      // As pointed at, without the fades: everything that can be there is.
      style.textContent = `
        .mini, .mini * { transition: none !important; animation: none !important }
        .mini { inset: auto !important; left: 0 !important; top: 0 !important }`
      document.head.append(style)
      const all = (q) => [...root.querySelectorAll(q)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0)
      const box = (e) => e.getBoundingClientRect()
      const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
      const bad = []
      const seen = {}
      for (const [w, h] of sizes) {
        root.style.width = `${w}px`
        root.style.height = `${h}px`
        const say = (what) => bad.push(`${w}x${h}: ${what}`)
        // The plan's table.
        const layout = h < 96 ? 'Strip' : w / h > 1.5 ? 'Card' : h >= 280 && w / h < 0.8 ? 'Tall' : 'Cover'
        seen[layout] = (seen[layout] ?? 0) + 1
        const parts = {
          title: all('.mini-title'),
          artist: all('.mini-artist'),
          times: all('.mini-times'),
          lyrics: all('.mini-lyrics'),
          rows: all('.mini-next button'),
          art: all('.mini-art'),
          buttons: all('.mini-button'),
          corner: all('.mini-window button'),
          track: all('.mini-track'),
        }
        const one = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.map((e) => ({ name: e.dataset.testid ?? k, e, r: box(e) }))]))
        const text = [...one.title, ...one.artist, ...one.times, ...one.lyrics]

        // Nothing leaves the window.
        for (const { name, r } of Object.values(one).flat())
          if (r.left < -0.1 || r.top < -0.1 || r.right > w + 0.1 || r.bottom > h + 0.1) say(`${name} is cut off (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`)

        // What each layout has.
        const names = new Set(one.buttons.map((b) => b.name))
        const want = (name, yes) => names.has(name) !== yes && say(`${name} is ${yes ? 'missing' : 'there'} in ${layout}`)
        want('mini-play', true)
        want('mini-next', true)
        if (layout === 'Strip') want('mini-previous', w >= 280)
        if (layout === 'Cover' || layout === 'Tall') want('mini-previous', true)
        if (layout === 'Card' && h >= 180 && w >= 350) want('mini-shuffle', true)
        if (one.title.length !== 1) say('no title')
        const large = layout === 'Card' && h >= 180 && w >= 350
        if ((one.lyrics.length > 0) !== (has.lyrics && (large || (layout === 'Tall' && h >= 330)))) say(`lyrics ${one.lyrics.length ? 'there' : 'missing'} in ${layout}`)
        const rows = layout === 'Tall' && h >= 500 ? has.rows : 0
        if (one.rows.length !== rows) say(`${one.rows.length} next songs, not ${rows}`)
        if ((one.times.length > 0) !== (large || layout === 'Tall')) say(`times ${one.times.length ? 'there' : 'missing'} in ${layout}`)
        if ((one.art.length > 0) !== !(layout === 'Strip' && w < 216)) say('the cover')

        // Nothing is squeezed.
        for (const { name, r } of one.buttons) if (Math.abs(r.width - r.height) > 0.6 || r.width < 33.5) say(`${name} is squeezed (${r.width}x${r.height})`)
        for (const { name, e, r } of text) if (r.height < Number.parseFloat(getComputedStyle(e).fontSize) * 1.15) say(`${name} is squeezed (${r.height} high)`)
        for (const { r } of one.title) if (r.width < 48) say(`the title has ${Math.round(r.width)} px`)
        for (const { r } of one.rows) if (r.height < 35.5 || r.width < 150) say(`a next song is squeezed (${r.width}x${r.height})`)
        for (const { r } of one.art) {
          if (layout === 'Cover') {
            if (Math.abs(r.width - w) > 0.6 || Math.abs(r.height - h) > 0.6) say('the cover does not fill the window')
          } else if (Math.abs(r.width - r.height) > 0.6 || r.width < 47) say(`the cover is ${Math.round(r.width)}x${Math.round(r.height)}`)
        }

        // Nothing covers anything else.
        const apart = (a, b, what) => {
          for (const x of a) for (const y of b) if (x !== y && meet(x.r, y.r)) say(`${x.name} and ${y.name} meet${what ? ` ${what}` : ''}`)
        }
        apart(one.buttons, one.buttons)
        apart(text, text)
        apart(text, one.buttons)
        apart(one.track, [...one.buttons, ...text, ...one.rows])
        apart(one.rows, [...one.buttons, ...text, ...one.rows])
        if (layout !== 'Cover') apart(one.art, [...one.buttons, ...text, ...one.rows, ...one.track])
        apart(one.corner, one.buttons)
        apart(one.corner, one.corner)
        const hides = layout === 'Strip' && w < 216 && !has.desk
        if (!hides) apart(one.corner, text)
        // Hyprland: what moves the window is the cover and the title and
        // nothing else. Counted as Chromium does it, also where it is cut off.
        if (has.drags) {
          const areas = [...root.querySelectorAll('*')].map((e) => [getComputedStyle(e).webkitAppRegion, e]).filter(([k, e]) => (k === 'drag' || k === 'no-drag') && e.checkVisibility()).map(([k, e]) => [k === 'drag', box(e)])
          const moves = (x, y) => areas.reduce((on, [drag, r]) => (x >= r.left && x < r.right && y >= r.top && y < r.bottom ? drag : on), false)
          for (let y = 8; y < h - 14; y += 8) if (moves(w - 3, y)) say(`the right edge moves it at ${y}`)
          for (let x = 8; x < w - 14; x += 8) if (moves(x, h - 2)) say(`the bottom edge moves it at ${x}`)
          if (moves(w - 5, h - 5)) say('the corner moves it')
          for (const { r } of one.title) for (let x = r.right + 2; x < w; x += 6) if (moves(x, r.top + r.height / 2)) say(`${Math.round(x - r.right)} px beside the title it moves`)
          const middle = ({ r }) => [r.left + r.width / 2, r.top + r.height / 2]
          for (const b of [...one.buttons, ...one.corner, ...one.rows]) if (moves(...middle(b))) say(`${b.name} moves it`)
          for (const b of [...one.title, ...(layout === 'Cover' ? [] : one.art)]) {
            const [x, y] = middle(b)
            if (!moves(x, y) && !one.corner.some(({ r }) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) say(`${b.name} doesn't move it`)
          }
        }
        // The buttons are under the pointer, not under something else.
        for (const { name, e, r } of [...one.buttons, ...one.corner, ...one.rows]) {
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          if (!e.contains(top) && !e.disabled) say(`${name} lies under ${top?.className || top?.tagName}`)
        }
      }
      style.remove()
      root.style.width = ''
      root.style.height = ''
      return { bad, seen, n: sizes.length }
    }, [sizes, has])

  const step = Number(process.env.STEP ?? 7)
  const sizes = []
  // The edges between the layouts, one pixel at a time.
  const heights = new Set([64, 65, 80, 94, 95, 96, 97, 178, 179, 180, 181, 279, 280, 281, 329, 330, 331, 499, 500, 501, 700])
  const widths = new Set([200, 201, 214, 215, 216, 217, 229, 230, 231, 235, 236, 237, 278, 279, 280, 281, 289, 290, 291, 349, 350, 351, 399, 400, 401, 700])
  for (let h = 64; h <= 700; h += step) heights.add(h)
  for (let w = 200; w <= 700; w += step) widths.add(w)
  for (const h of heights) for (const w of widths) sizes.push([w, h])
  // Both sides of 3:2 and 4:5.
  for (let h = 96; h <= 466; h += 3) for (const d of [-1, 0, 1]) if (h * 1.5 + d >= 200) sizes.push([Math.round(h * 1.5) + d, h])
  for (let h = 280; h <= 700; h += 3) for (const d of [-1, 0, 1]) if (h * 0.8 + d >= 200) sizes.push([Math.round(h * 0.8) + d, h])

  const full = { lyrics: true, rows: 3 }
  const runs = [
    ['Glass, everything on', {}, {}, full],
    ['Liquid Glass, everything on', {}, { theme: 'liquid-glass' }, full],
    ['no lyrics', { lyrics: null }, {}, { lyrics: false, rows: 3 }],
    ['no next songs', { next: [] }, {}, { lyrics: true, rows: 0 }],
    ['neither', { lyrics: null, next: [] }, { theme: 'liquid-glass' }, { lyrics: false, rows: 0 }],
    ['one next song, no heart', { next: [{ index: 1, key: 'a', title: 'Low', artist: 'B', cover: null }], liked: null }, {}, { lyrics: true, rows: 1 }],
    ['very long title and artist', { song: { id: 'y', title: 'An Unusually Long Title That Goes On and On '.repeat(3), artist: 'The Extremely Long Named Orchestra of Somewhere '.repeat(3), cover: null } }, {}, full],
    ['Reduce effects', {}, { theme: 'liquid-glass', reduceEffects: true }, full],
    ['moved by the desktop (Hyprland)', {}, {}, { ...full, desk: true }, { ownDrag: false, ownResize: true, snap: false }],
    ['no song', { song: null, lyrics: null, next: [], playing: false, canSeek: false, duration: 0, hasNext: false, hasPrev: false, canShuffle: false }, {}, null],
  ]
  for (const [name, change, look, has, abilities] of runs) {
    await put(change, look, abilities)
    if (!has) {
      // Without a song there are no times; the rest has its place.
      const r = await measure(sizes, { lyrics: false, rows: 0 })
      const bad = r.bad.filter((b) => !/times missing/.test(b))
      check(`${name}: ${r.n} sizes`, bad)
      continue
    }
    const { bad, seen, n } = await measure(sizes, has)
    check(`${name}: ${n} sizes`, bad, Object.entries(seen).map(([k, v]) => `${k} ${v}`).join(', '))
  }

  // Every ninth size is enough for what the desktop may take hold of.
  await put({ song: { id: 'y', title: 'An Unusually Long Title That Goes On and On '.repeat(3), artist: 'The Extremely Long Named Orchestra of Somewhere '.repeat(3), cover: null } }, {}, { ownDrag: false, ownResize: true, snap: false })
  await sleep(500)
  const held = await measure(sizes.filter((_, i) => i % 9 === 0), { ...full, desk: true, drags: true })
  check(`Hyprland: only the cover and the title move it, every edge resizes: ${held.n} sizes`, held.bad)

  // The few words after the wheel are always whole.
  await put({ volumeFixed: true })
  for (const [w, h] of [[200, 64], [240, 70], [200, 96], [340, 124], [200, 200], [220, 300]]) {
    await resizeMini(s, w, h)
    await sleep(250)
    await mini.mouse.move(w / 2, 20)
    await mini.mouse.wheel(0, 120)
    await sleep(250)
    const r = await mini.evaluate(() => {
      const e = document.querySelector('.mini-said')
      const b = e.getBoundingClientRect()
      return { shown: e.dataset.shown, text: e.textContent, in: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && e.scrollWidth <= e.clientWidth + 1, w: innerWidth }
    })
    check(`"${r.text}" is whole at ${w}x${h}`, r.shown === 'true' && r.in && r.text ? [] : [JSON.stringify(r)])
  }
} finally {
  await s.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
