// The same card stays under the eye (0.7.5): deep in Albums, the first card
// below the header keeps its place while the right-hand panel opens, closes
// and turns round, while the window is dragged across a column breakpoint,
// and when coming Back from an album. Sampled on every frame of the real
// slide. Also: the user's own scrolling during a slide is kept, a new filter
// starts at the top, another account starts at the top.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-grid-anchor.mjs
//   REPORT_ONLY=1 prints the numbers without failing (0.7.4: the card jumps).
import path from 'node:path'
import { api, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-grid-anchor'), fresh: true })
const { win, app } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
    const box = () => document.querySelector('#main-scroll-area #scroll-viewport')
    window.__grid = {
      box,
      // The first card that starts below the pinned header.
      first() {
        const top = box().getBoundingClientRect().top
        const cards = [...box().querySelectorAll('[data-testid=card-image-link]')]
          .map((a) => ({ href: a.getAttribute('href'), y: a.getBoundingClientRect().top - top, x: a.getBoundingClientRect().left }))
          .filter((c) => c.y >= 100)
          .sort((a, b) => a.y - b.y || a.x - b.x)
        return cards[0] ?? null
      },
      at(href) {
        const a = box().querySelector(`[data-testid=card-image-link][href="${href}"]`)
        return a ? a.getBoundingClientRect().top - box().getBoundingClientRect().top : null
      },
      visible: () => {
        const b = box().getBoundingClientRect()
        const r = [...box().querySelectorAll('[data-testid=card-image-link]')].map((a) => a.getBoundingClientRect()).filter((x) => x.bottom > b.top && x.top < b.bottom)
        return { cards: r.length, lowest: Math.max(...r.map((x) => x.bottom)) - b.top, view: b.height }
      },
      /** Runs `act`, then follows one card on every frame for `ms`. */
      async follow(href, ms, act) {
        const ys = []
        act?.()
        const t0 = performance.now()
        while (performance.now() - t0 < ms) {
          // After the frame: in a frame callback the cards already have this
          // frame's width while the grid's observers still have to run.
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
          ys.push(this.at(href))
          const g = document.querySelector('[data-grid-key]')?.parentElement
          ;(ys.length === 1 ? (window.__tops = []) : window.__tops).push([box().scrollTop, g?.style.top.slice(5, 12), g?.style.getPropertyValue('--gw').slice(-3)])
        }
        return ys
      },
    }
  }, songs)
  const press = (id) => `document.querySelector('[data-testid=${id}]').click()`
  const span = (ys, y0) => {
    const seen = ys.filter((y) => y !== null)
    return { lost: ys.length - seen.length, off: seen.length ? Math.max(...seen.map((y) => Math.abs(y - y0))) : Infinity, end: seen.length ? seen.at(-1) - y0 : null }
  }
  const deep = async (px) => {
    await win.evaluate(async (to) => {
      const el = window.__grid.box()
      for (let i = 0; i < 120 && el.scrollTop < to - 1; i++) {
        const before = el.scrollTop
        el.scrollTop = Math.min(to, el.scrollTop + 700)
        await new Promise((r) => setTimeout(r, 70))
        if (el.scrollTop === before) await new Promise((r) => setTimeout(r, 400))
      }
      await new Promise((r) => setTimeout(r, 900))
    }, px)
  }
  // `steps`: [after ms, the button to press or how far to scroll].
  const run = (href, ms, steps) =>
    win.evaluate(
      ({ href, ms, steps }) =>
        window.__grid.follow(href, ms, () => {
          for (const [at, what] of steps) {
            const act = () => {
              if (typeof what === 'number') window.__grid.box().scrollTop += what
              else document.querySelector(`[data-testid=${what}]`).click()
            }
            if (at) setTimeout(act, at)
            else act()
          }
        }),
      { href, ms, steps },
    )

  // A card under the pointer is lifted by 2 px, and after the sign-in the
  // pointer rests somewhere in the middle of the window.
  await win.mouse.move(5, 895)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await setWindowSize(app, [1440, 900])
    // The page remembers its last filter: start from the default one.
    await win.evaluate(() => {
      localStorage.removeItem('albums-list-filter')
      window.location.hash = '/library/genres'
    })
    await sleep(800)
    await win.evaluate(() => (window.location.hash = '/library/albums'))
    await sleep(2500)
    await deep(9037)
    for (const id of ['player-queue-button', 'player-lyrics-button']) {
      const c = await win.evaluate(() => window.__grid.first())
      const top = await win.evaluate(() => window.__grid.box().scrollTop)
      for (const dir of ['opens', 'closes']) {
        const r = span(await run(c.href, 1300, [[0, id]]), c.y)
        const v = await win.evaluate(() => window.__grid.visible())
        check(`${theme}: ${id.split('-')[1]} ${dir}: ${c.href.slice(-6)} stays`, r.lost === 0 && r.off <= 1.01 && v.lowest >= v.view - 140, `off by at most ${r.off.toFixed(2)} px, ${r.end?.toFixed(2)} at the end; ${v.cards} cards drawn`)
      }
      const back = await win.evaluate(() => window.__grid.box().scrollTop)
      check(`${theme}: open and close leave the scroll position`, Math.abs(back - top) <= 1, `${top} → ${back}`)
    }
    // Turned round half-way, twice.
    {
      const c = await win.evaluate(() => window.__grid.first())
      const q = 'player-queue-button'
      const ys = await run(c.href, 1700, [[0, q], [120, q], [230, q], [520, q]])
      const r = span(ys, c.y)
      if (r.off > 1.01) console.log('      ', JSON.stringify(ys.map((y) => y && Math.round(y))), await win.evaluate(() => window.__tops?.map((t) => t.join('/')).join(' ')))
      check(`${theme}: turned round on the way: stays`, r.lost === 0 && r.off <= 1.01, `off by at most ${r.off.toFixed(2)} px`)
    }
    // The user scrolls during the slide: exactly that much, no more.
    {
      const c = await win.evaluate(() => window.__grid.first())
      const ys = await run(c.href, 1800, [[0, 'player-queue-button'], [120, -150]])
      const end = ys.at(-1)
      check(`${theme}: scrolling 150 px during the slide moves 150 px`, end !== null && Math.abs(end - c.y - 150) <= 1.5, `moved ${(end - c.y).toFixed(1)}`)
      await win.evaluate(press('player-queue-button'))
      await sleep(1300)
    }
    // At the end of a list that is all there: no gap below, no way past it.
    {
      const genre = (await api('getGenres')).genres.genre.filter((g) => g.albumCount > 60).sort((a, b) => a.albumCount - b.albumCount)[0]
      await win.evaluate((h) => (window.location.hash = h), `/library/genres/${encodeURIComponent(genre.value)}`)
      await sleep(2500)
      await win.evaluate(() => (window.__grid.box().scrollTop = 1e9))
      await sleep(500)
      const low = () => win.evaluate(() => { const b = window.__grid.box(); return b.scrollHeight - b.clientHeight - b.scrollTop })
      const ds = []
      for (let i = 0; i < 2; i++) {
        await win.evaluate(press('player-queue-button'))
        await sleep(1300)
        ds.push(await low())
      }
      const v = await win.evaluate(() => window.__grid.visible())
      check(`${theme}: at the end of ${genre.value}: a full view, nothing past the end`, ds.every((d) => d >= -1) && v.cards >= 12, `${ds.map((d) => d.toFixed(0))} px from the end, ${v.cards} cards`)
      await win.evaluate(() => (window.location.hash = '/library/albums'))
      await sleep(2500)
    }
    // The window crosses a breakpoint (6 → 4 → 6 columns).
    {
      await deep(4000)
      await win.evaluate(() => (window.__grid.box().scrollTop = 4000))
      await sleep(700)
      const c = await win.evaluate(() => window.__grid.first())
      await setWindowSize(app, [1000, 900])
      await sleep(1500)
      const seen = await win.evaluate((h) => window.__grid.at(h), c.href)
      check(`${theme}: narrower window, other columns: the card is still there`, seen !== null && Math.abs(seen - c.y) <= 2, `${c.y.toFixed(0)} → ${seen?.toFixed(0)}`)
      await setWindowSize(app, [1440, 900])
      await sleep(1500)
    }
    // Into an album and Back.
    {
      await win.mouse.move(5, 895)
      await sleep(300)
      const c = await win.evaluate(() => window.__grid.first())
      const width = await win.evaluate(() => innerWidth)
      await win.locator(`[data-testid=card-image-link][href="${c.href}"]`).first().click({ position: { x: 20, y: 20 } })
      await win.waitForFunction(() => window.location.hash.includes('/library/albums/'), null, { timeout: 5000 })
      await sleep(900)
      // Followed from the first frame the grid is back in.
      const y = await win.evaluate(async (href) => {
        history.back()
        const ys = []
        const t0 = performance.now()
        while (performance.now() - t0 < 1500) {
          await new Promise((r) => requestAnimationFrame(r))
          if (document.querySelector('[data-grid-key]') || document.querySelectorAll('#main-scroll-area [data-testid=card-image-link]').length > 30) ys.push(window.__grid.at(href))
        }
        return { ys, focus: document.activeElement?.closest('a')?.getAttribute('href') ?? document.activeElement?.tagName }
      }, c.href)
      const r = span(y.ys, c.y)
      check(`${theme}: Back shows ${c.href.slice(-6)} at once, in place`, r.lost === 0 && r.off <= 2.5, `off ${r.off.toFixed(1)}, missing in ${r.lost} of ${y.ys.length} frames, window ${width}`)
      check(`${theme}: … with the keyboard on it`, y.focus === c.href, String(y.focus))
    }
    // Another filter starts at the top; Back returns to the place.
    {
      await win.mouse.move(5, 895) // a card under the pointer is lifted by 2 px
      await sleep(400)
      const c = await win.evaluate(() => window.__grid.first())
      const before = await win.evaluate(() => window.__grid.box().scrollTop)
      // From the keyboard: a mouse click by the test would scroll the page to
      // the button first (in Liquid Glass it leaves with the page).
      await win.evaluate(() => document.querySelector('button:has(svg.lucide-list-filter), button:has(svg.lucide-funnel)').focus({ preventScroll: true }))
      await win.keyboard.press('Enter')
      await sleep(300)
      await win.evaluate(() => document.querySelector('[role=menuitemcheckbox]').focus({ preventScroll: true }))
      await win.keyboard.press('Enter')
      await sleep(1800)
      const top = await win.evaluate(() => window.__grid.box().scrollTop)
      const went = await win.evaluate(() => window.location.hash)
      check(`${theme}: a new filter starts at the top`, top === 0, `${before} → ${top}`)
      await win.evaluate(() => history.back())
      await sleep(1500)
      const y = await win.evaluate((h) => window.__grid.at(h), c.href)
      check(`${theme}: Back to the first filter: the same card`, y !== null && Math.abs(y - c.y) <= 1.5, `${c.y.toFixed(1)} → ${y?.toFixed(1)}; ${went} → ${await win.evaluate(() => `${window.location.hash} ${window.__grid.box().scrollTop}`)}`)
    }
  }
  // Another account doesn't inherit the place.
  await win.evaluate(() => {
    window.location.hash = '/'
    window.__cp.app.setState((st) => {
      st.data.username = 'someone-else'
    })
  })
  await sleep(800)
  await win.evaluate(() => {
    window.__cp.app.setState((st) => {
      st.data.username = 'admin'
    })
  })
  await sleep(300)
  const other = await win.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('grid_albums_last_row_index') ?? 'null')
    return saved?.account ?? null
  })
  check('saved places carry their account', typeof other === 'string' && other.startsWith('admin@'), String(other))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
