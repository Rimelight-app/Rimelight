// 0.8.0 (F6): the page beside the right-hand panel. It takes its new width in
// one step; covers, texts, columns and tools glide there with the panel.
//
// The approved motion is exactly 0.7.5's, only made another way: at every
// moment a cover is where it would be if the page's edge were at the panel's
// place on its way. So for each page the places with the panel closed and open
// are read at rest, and in every frame of a slide everything must be between
// the two, as far as the panel is on its own way (`far`).
//
//   way     both directions, Queue and Lyrics, at the top and scrolled
//   once    the page is laid out for one new width, not for one per frame, and
//           no element of it is made anew
//   turn    turned round at 15, 50 and 85 %: from where things are drawn, in
//           the panel's own time
//   end     nothing is left behind: no animation, no mark, everything at the
//           places it has at rest; also after fast clicks
//   quiet   Queue <-> Lyrics moves nothing on the page; with reduced motion
//           everything is in place at once
//   idle    while it slides the window has nothing to do: every animation is
//           one the compositor can run alone. A single one that it can't (a
//           colour, an icon that is an SVG, inline text) wakes the window for
//           every picture, and that recalculates all the others, too
//   resize  the window changing during the slide, also to another number of
//           columns
//
// The screen must be 1700 pixels wide or more (8 columns).
// Usage: SIZE=1720x1000 node e2e-panel-glide.mjs [ONLY=albums,home] [THEMES=glass]
import path from 'node:path'
import { api, findPlaylist, go, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failed++
}
const s = await launch({ userData: path.join(RIG, 'userdata-glide'), fresh: true, size: [1440, 900] })
const { win, app } = s
const list = await findPlaylist('Playlist 300')
const songs = (await api('getPlaylist', { id: list.id })).playlist.entry
const some = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 3, offset: 400 })).albumList2.album[0]

await win.evaluate((l) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  // Home's large cards would go on by themselves meanwhile.
  window.__cp.app.getState().pages.setHomeAutoScrollEnabled(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 0)
  a.setPlayingState(false)

  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const frame = () => new Promise((r) => requestAnimationFrame(r))
  const panel = () => document.querySelector('[data-testid=side-panel-queue]').closest('aside')
  const area = () => document.querySelector('#main-scroll-area')
  const click = (id) => document.querySelector(`[data-testid=player-${id}-button]`).click()
  /** What moves on a page: covers, the texts under them, tools, cells. */
  const things = () => {
    const view = area().getBoundingClientRect()
    return [
      ...area().querySelectorAll(
        '[data-stretch], [data-testid=card-title], [data-testid=card-subtitle], [data-testid$=-button], [role=cell], [role=columnheader], h1, h2, h3, [data-testid=preview-list-show-more]',
      ),
    ].filter((e) => {
      const r = e.getBoundingClientRect()
      // Not what lies on a cover (its Play button): that goes with the cover.
      return r.width && r.bottom > view.top && r.top < view.bottom && r.left < innerWidth && !e.closest('[aria-hidden=true]') && !e.parentElement.closest('[data-stretch]')
    })
  }
  /** Where a page's carousels end. */
  const edge = () => {
    const page = area().querySelector('.cp-page-in')
    return page.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(page).paddingRight) - 32
  }
  const place = (e) => {
    const r = e.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
  }
  /** How far the panel is on its way in: 0 closed, 1 open. */
  const far = () => {
    const p = panel()
    const out = document.documentElement.classList.contains('liquid-glass') ? p.offsetWidth + 24 : 24
    return 1 - new DOMMatrixReadOnly(getComputedStyle(p).transform).m41 / out
  }
  const slides = () =>
    [...area().getAnimations({ subtree: true }), ...panel().getAnimations()].filter(
      (x) => !x.timeline?.source && x.playState !== 'finished' && x.effect.getTiming().duration <= 300,
    )
  window.__glide = {
    wait, frame, panel, click, things, place, far, slides,
    marks: () => document.querySelectorAll('[data-gliding], [data-lit]').length,
    /** The two places of everything in view, read at rest. */
    async learn(tab) {
      // Once before: a page that is short beside the panel can't be scrolled
      // as far, and stays where that left it.
      click(tab)
      await wait(900)
      click(tab)
      await wait(900)
      this.els = things()
      const shut = this.els.map(place)
      const shutEdge = edge()
      click(tab)
      await wait(1000)
      const open = this.els.map(place)
      const openEdge = edge()
      // In view only when it is open (rows get shorter): its place is learnt.
      this.more = things().filter((e) => !this.els.includes(e))
      const moreOpen = this.more.map(place)
      click(tab)
      await wait(900)
      const moreShut = this.more.map(place)
      this.els.push(...this.more)
      this.shut = [...shut, ...moreShut]
      this.open = [...open, ...moreOpen]
      // Rows are reused: only what still shows the same counts.
      this.keep = this.els.map((e, i) => e.isConnected && Math.abs(this.shut[i].w) > 0 && Math.abs(this.open[i].w) > 0)
      // Cut off at the carousel's edge at both ends: it must not be seen on
      // the way either, wherever it is.
      this.cut = this.els.map((_, i) => this.shut[i].x > shutEdge - 2 && this.open[i].x > openEdge - 2)
      return this.keep.filter(Boolean).length
    },
    /** Off by how much, pixels, at `p` of the way? */
    off(p) {
      let most = 0
      let who = ''
      this.els.forEach((e, i) => {
        if (!this.keep[i]) return
        if (this.cut[i]) {
          if (p > 0.001 && p < 0.999 && e.checkVisibility({ opacityProperty: true })) {
            most = 999
            who = `${e.dataset.testid ?? e.tagName} is seen beyond the edge`
          }
          return
        }
        const [a, b, is] = [this.shut[i], this.open[i], place(e)]
        const cover = e.hasAttribute('data-stretch')
        for (const k of cover ? ['x', 'y', 'w'] : ['x', 'y']) {
          const d = Math.abs(is[k] - (a[k] + p * (b[k] - a[k])))
          if (d > most) {
            most = d
            who = `${e.dataset.testid ?? e.getAttribute('role') ?? e.tagName} ${k} ${is[k].toFixed(1)} between ${a[k].toFixed(1)} and ${b[k].toFixed(1)}`
          }
        }
      })
      return { most, who }
    },
    /** One slide, looked at in every frame. */
    async watch(tab, ms = 700) {
      const sizes = new Set()
      const seen = []
      const card = this.els.find((e) => e.hasAttribute('data-stretch')) ?? this.els.at(-1)
      let worst = { most: 0, who: '' }
      let gap = Number.POSITIVE_INFINITY
      const liquid = document.documentElement.classList.contains('liquid-glass')
      click(tab)
      const t0 = performance.now()
      while (performance.now() - t0 < ms) {
        await frame()
        const p = far()
        sizes.add(card.offsetWidth)
        const now = this.off(p)
        if (p > 0.001 && p < 0.999) seen.push(p)
        if (now.most > worst.most) worst = { ...now, p }
        if (liquid) {
          const left = panel().getBoundingClientRect().left
          for (const [i, e] of this.els.entries())
            if (this.keep[i] && !this.cut[i] && e.hasAttribute('data-stretch')) gap = Math.min(gap, left - place(e).x - place(e).w)
        }
      }
      return { worst, frames: seen.length, sizes: sizes.size, left: slides().length, marks: this.marks(), gone: this.els.filter((e, i) => this.keep[i] && !e.isConnected).length, gap: Number.isFinite(gap) ? gap : null }
    },
    /** Stops a slide at `at` of its time and turns it round there. */
    async turn(tab, at) {
      click(tab)
      for (let i = 0; i < 90 && !slides().length; i++) await frame()
      const all = slides()
      for (const a of all) {
        a.pause()
        a.currentTime = a.effect.getComputedTiming().duration * at
      }
      const p = far()
      const before = this.off(p)
      const was = this.els.map(place)
      click(tab)
      // The new slide has begun, no frame of it is drawn yet.
      await Promise.resolve()
      await Promise.resolve()
      await new Promise((r) => queueMicrotask(r))
      const view = area().getBoundingClientRect()
      let jump = 0
      let who = ''
      this.els.forEach((e, i) => {
        const is = place(e)
        if (!this.keep[i] || this.cut[i]) return
        // Out of view before and after: nobody sees it.
        if (Math.min(is.y, was[i].y) > view.bottom || Math.max(is.y + is.h, was[i].y + was[i].h) < view.top) return
        const d = Math.max(Math.abs(is.x - was[i].x), Math.abs(is.y - was[i].y))
        if (d > jump) {
          jump = d
          who = `${e.dataset.testid ?? e.getAttribute('role') ?? e.tagName} from ${was[i].x.toFixed(0)}, ${was[i].y.toFixed(0)} to ${is.x.toFixed(0)}, ${is.y.toFixed(0)}`
        }
      })
      const time = (x) => x.effect.getComputedTiming().duration
      const own = panel().getAnimations().filter((x) => x.transitionProperty === 'transform').map(time)[0]
      const page = area().getAnimations({ subtree: true }).filter((x) => !x.timeline?.source && !x.transitionProperty).map(time)[0]
      await wait(700)
      return { p, before, jump, who, own, page, end: this.off(far()), left: slides().length, marks: this.marks() }
    },
  }
}, songs)

/**
 * What runs while it slides, the button pressed by a real pointer (its own
 * answer to the press runs at the same time): everything the compositor can't
 * run alone. Then, only the slide itself: how often the page was restyled
 * between 60 and 200 ms after it began, in the quietest of three (a cover that
 * arrives in the queue wakes the page, too).
 */
async function idle(tab) {
  await win.locator(`[data-testid=player-${tab}-button]`).hover()
  await win.mouse.down()
  await sleep(70)
  await win.mouse.up()
  const busy = await win.evaluate(async () => {
    const g = window.__glide
    for (let i = 0; i < 60 && !g.slides().length; i++) await g.frame()
    const can = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity'])
    const out = new Set()
    for (let i = 0; i < 6; i++) {
      for (const a of document.getAnimations()) {
        const el = a.effect?.target
        if (!el || a.playState !== 'running' || a.timeline?.source) continue
        // A property that isn't drawn anywhere (the queue's covers fading in
        // out of view) needs no picture either.
        const props = a.effect.getKeyframes().flatMap((k) => Object.keys(k)).filter((k) => !/^(offset|computedOffset|easing|composite)$/.test(k))
        const bad = props.find((p) => !can.has(p))
        const own = !a.effect.pseudoElement
        const why = bad ?? (own && el instanceof SVGElement ? 'an SVG' : own && getComputedStyle(el).display === 'inline' ? 'inline' : '')
        if (why) out.add(`${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).slice(0, 40)}: ${why}`)
      }
      await g.frame()
    }
    return [...out]
  })
  await win.mouse.move(5, 895)
  await sleep(700)
  let styles = Number.POSITIVE_INFINITY
  for (let i = 0; i < 3; i++) {
    // There and back again, so this slide goes the way the first one did.
    await win.evaluate((t) => window.__glide.click(t), tab)
    await sleep(800)
    styles = Math.min(styles, await restyled(tab))
  }
  return { styles, busy }
}

async function restyled(tab) {
  const events = []
  const on = (e) => events.push(...e.value)
  s.cdp.on('Tracing.dataCollected', on)
  await s.cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' })
  await sleep(200)
  await win.evaluate(async (t) => {
    const g = window.__glide
    g.click(t)
    // No waiting for frames in here: that would wake the page by itself.
    await new Promise((done) => {
      const look = () => (g.slides().length ? done() : setTimeout(look, 4))
      look()
    })
    console.timeStamp('slide')
    await g.wait(700)
  }, tab)
  const done = new Promise((r) => s.cdp.once('Tracing.tracingComplete', r))
  await s.cdp.send('Tracing.end')
  await done
  s.cdp.off('Tracing.dataCollected', on)
  const t0 = events.find((e) => e.name === 'TimeStamp' && /slide/.test(JSON.stringify(e.args)))
  return events.filter((e) => e.name === 'UpdateLayoutTree' && e.pid === t0.pid && e.tid === t0.tid && e.ts > t0.ts + 60_000 && e.ts < t0.ts + 200_000).length
}

const PAGES = {
  albums: ['/library/albums'],
  'albums, scrolled': ['/library/albums', 6300],
  home: ['/'],
  'home, scrolled': ['/', 420],
  artist: [`/library/artists/${some.artistId}`],
  album: [`/library/albums/${some.id}`],
  playlist: [`/library/playlists/${list.id}`],
  'playlist, scrolled': [`/library/playlists/${list.id}`, 2600],
  songs: ['/library/songs'],
  favorites: ['/library/favorites'],
  statistics: ['/stats'],
}
const ONLY = process.env.ONLY?.split(',')
const THEMES = process.env.THEMES?.split(',') ?? ['glass', 'liquid-glass']
const px = (n) => `${n.toFixed(2)} px`

try {
  for (const theme of THEMES) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(900)
    // Everything once: the panel's code and its covers.
    for (const tab of ['queue', 'queue', 'lyrics', 'lyrics']) {
      await win.evaluate((t) => window.__glide.click(t), tab)
      await sleep(900)
    }
    await win.mouse.move(5, 895)

    for (const [name, [hash, scroll]] of Object.entries(PAGES)) {
      if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue
      await go(win, '/library/genres', 500)
      await go(win, hash, name === 'statistics' ? 6000 : 2600)
      if (scroll)
        await win.evaluate(async (y) => {
          const v = document.querySelector('#main-scroll-area #scroll-viewport')
          for (let i = 0; i < 40 && v.scrollTop < y - 1; i++) {
            v.scrollTop = Math.min(y, v.scrollTop + 700)
            await window.__glide.wait(60)
          }
          await window.__glide.wait(900)
        }, scroll)
      const tab = scroll ? 'lyrics' : 'queue'
      const n = await win.evaluate((t) => window.__glide.learn(t), tab)
      for (const dir of ['in', 'out']) {
        const r = await win.evaluate((t) => window.__glide.watch(t), tab)
        const label = `${theme}, ${name}, ${tab} ${dir}`
        check(`${label}: everything goes with the panel`, r.frames >= 1 && r.worst.most <= 1.5 && n >= 4, `${n} things, ${r.frames} frames, at most ${px(r.worst.most)} off${r.worst.most > 1.5 ? ` at ${r.worst.p?.toFixed(2)}: ${r.worst.who}` : ''}`)
        check(`${label}: laid out once, nothing made anew, nothing left`, r.sizes <= 2 && !r.gone && !r.left && !r.marks, `${r.sizes - 1} new widths, ${r.gone} gone, ${r.left} still moving, ${r.marks} marks`)
        if (!scroll) {
          // There and back again, so the next direction starts as this one did.
          await win.evaluate((t) => window.__glide.click(t), tab)
          await sleep(700)
          const w = await idle(tab)
          check(`${label}: the window has nothing to do meanwhile`, !w.busy.length && w.styles <= 3, `restyled ${w.styles} times${w.busy.length ? `; not for the compositor: ${w.busy.slice(0, 4).join(' | ')}` : ''}`)
        }
        if (r.gap !== null) check(`${label}: no cover under the panel`, r.gap >= 40, `${r.gap.toFixed(0)} px between`)
      }
      if (scroll && !name.startsWith('albums')) continue
      for (const at of [0.15, 0.5, 0.85]) {
        for (const dir of ['in', 'out']) {
          if (dir === 'out') {
            await win.evaluate((t) => window.__glide.click(t), tab)
            await sleep(700)
          }
          const r = await win.evaluate(([t, x]) => window.__glide.turn(t, x), [tab, at])
          check(
            `${theme}, ${name}: turned round at ${at * 100} % of the way ${dir}`,
            r.before.most <= 1.5 && r.jump <= 0.6 && Math.abs(r.own - r.page) <= 2 && r.end.most <= 0.6 && !r.left && !r.marks,
            `no jump: ${px(r.jump)}${r.jump > 0.6 ? ` ${r.who}` : ''}; ${r.page?.toFixed(0)} ms like the panel's ${r.own?.toFixed(0)}; ${px(r.end.most)} off at the end${r.end.most > 0.6 ? `: ${r.end.who}` : ''}`,
          )
          if (dir === 'out') {
            await win.evaluate((t) => window.__glide.click(t), tab)
            await sleep(700)
          }
        }
      }
    }

    if (ONLY) continue
    await go(win, '/library/albums', 2500)
    await win.evaluate(() => window.__glide.learn('queue'))
    // Fast clicks: each slide begins from the last one's middle.
    for (const gaps of [[40, 40, 40, 40, 40, 40, 40], [90, 60, 90, 60, 90], [150, 30, 150, 30]]) {
      await win.evaluate(async (g) => {
        for (const ms of [...g, 0]) {
          window.__glide.click('queue')
          if (ms) await window.__glide.wait(ms)
        }
        await window.__glide.wait(900)
      }, gaps)
      const r = await win.evaluate(() => ({ p: window.__glide.far(), off: window.__glide.off(Math.round(window.__glide.far())), left: window.__glide.slides().length, marks: window.__glide.marks() }))
      const want = gaps.length % 2 ? 0 : 1
      check(`${theme}: ${gaps.length + 1} fast clicks end in the last one`, Math.abs(r.p - want) < 0.001 && r.off.most <= 0.6 && !r.left && !r.marks, `panel ${r.p.toFixed(2)}, ${px(r.off.most)} off`)
      if (want) {
        await win.evaluate(() => window.__glide.click('queue'))
        await sleep(800)
      }
    }
    // Queue <-> Lyrics: the page is not concerned.
    await win.evaluate(() => window.__glide.click('queue'))
    await sleep(900)
    const quiet = await win.evaluate(async () => {
      let most = 0
      for (const id of ['side-panel-lyrics', 'side-panel-queue']) {
        document.querySelector(`[data-testid=${id}]`).click()
        for (let i = 0; i < 20; i++) {
          await window.__glide.frame()
          most = Math.max(most, window.__glide.off(1).most)
        }
      }
      return most
    })
    check(`${theme}: from Queue to Lyrics and back the page stands still`, quiet <= 0.6, px(quiet))
    await win.evaluate(() => window.__glide.click('queue'))
    await sleep(800)

    // Reduced motion: there at once, in the first frame that is drawn.
    await win.emulateMedia({ reducedMotion: 'reduce' })
    await sleep(400)
    for (const [dir, p] of [['in', 1], ['out', 0]]) {
      const r = await win.evaluate(async (at) => {
        window.__glide.click('queue')
        await window.__glide.frame()
        return { off: window.__glide.off(at), left: window.__glide.slides().length, marks: window.__glide.marks() }
      }, p)
      check(`${theme}: reduced motion, ${dir}: in place at once`, r.off.most <= 0.6 && !r.left && !r.marks, `${px(r.off.most)} off`)
      await sleep(400)
    }
    await win.emulateMedia({ reducedMotion: 'no-preference' })

    // The window changes during the slide: nothing left behind, and the cards
    // fill the page that there is then.
    for (const [from, to, columns] of [[[1440, 900], [1340, 860], 6], [[1600, 900], [1500, 900], 6], [[1500, 900], [1600, 900], 8]]) {
      await setWindowSize(app, from)
      await sleep(1300)
      const first = await win.evaluate(() => {
        const cards = [...document.querySelectorAll('[data-grid-key]')]
        return cards.filter((c) => c.dataset.rowIndex === cards[0].dataset.rowIndex).length
      })
      if (first !== (from[0] >= 1536 ? 8 : 6)) check(`${theme}: ${from.join('×')}: the test can start`, false, `${first} columns`)
      for (const open of [true, false]) {
        await win.evaluate(() => window.__glide.click('queue'))
        await sleep(90)
        await setWindowSize(app, to)
        await sleep(1700)
        const r = await win.evaluate(() => {
          const page = document.querySelector('#main-scroll-area .cp-page-in')
          const st = getComputedStyle(page)
          const right = page.getBoundingClientRect().right - Number.parseFloat(st.paddingRight) - 32
          const cards = [...document.querySelectorAll('[data-grid-key]')]
          const first = cards.filter((c) => c.dataset.rowIndex === cards[0].dataset.rowIndex)
          return { columns: first.length, off: Math.abs(Math.max(...first.map((c) => c.getBoundingClientRect().right)) - right), left: window.__glide.slides().length, marks: window.__glide.marks() }
        })
        check(`${theme}: ${from.join('×')} → ${to.join('×')} while it ${open ? 'opens' : 'closes'}`, r.columns === columns && r.off <= 1 && !r.left && !r.marks, `${r.columns} columns, ${px(r.off)} off`)
        await setWindowSize(app, from)
        await sleep(1300)
      }
    }
    await setWindowSize(app, [1440, 900])
    await sleep(1200)
  }
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
