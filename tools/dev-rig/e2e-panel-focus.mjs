// The right-hand panel's focus, Escape and last-one-wins (0.7.5), both themes:
//   - closing with the keyboard in the panel gives it back to the button that
//     opened it; focus elsewhere is left alone; hidden content is inert;
//   - Escape in the panel closes the panel only;
//   - reduced motion turned on half-way finishes at once;
//   - rapid mixed clicks, a theme change and a resize during the slide end in
//     the last thing asked for, and nothing is left running.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-panel-focus.mjs
import path from 'node:path'
import { api, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const s = await launch({ size: [1280, 800], userData: path.join(RIG, 'userdata-panel-focus'), fresh: true })
const { win, app } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
// How far the page's content ends from the window's edge: 12 px, 384 beside the
// panel. (Up to 0.7.5 a padding that moved; since 0.8.0 the page takes it at
// once and what is on it glides, so both are looked at: the room and what still
// moves on the page.)
await win.addInitScript(() => {
  window.__room = () => {
    const page = document.querySelector('#main-scroll-area .cp-page-in')
    const st = getComputedStyle(page)
    const inset = getComputedStyle(document.querySelector('[data-slot=page-inset]'))
    return ['marginRight', 'paddingRight'].reduce((n, k) => n + Number.parseFloat(st[k]), Number.parseFloat(inset.paddingRight))
  }
  window.__moving = (panel) =>
    panel.getAnimations().length +
    document.querySelector('#main-scroll-area').getAnimations({ subtree: true }).filter((a) => !a.timeline?.source).length
})
await win.reload()
await win.waitForFunction(() => window.__cp?.player && document.querySelector('[data-testid=side-panel-queue]'), null, { timeout: 30000 })
await sleep(1500)
const state = () =>
  win.evaluate(() => {
    const p = document.querySelector('[data-testid=side-panel-queue]').closest('aside')
    const r = p.getBoundingClientRect()
    const st = window.__cp.player.getState().playerState
    return {
      open: p.hasAttribute('data-shown'),
      hidden: p.getAttribute('aria-hidden') === 'true',
      inert: p.inert,
      right: Math.round(r.right),
      width: innerWidth,
      pad: Math.round(window.__room()),
      tab: p.querySelector('[aria-pressed=true]')?.dataset.testid ?? null,
      rows: p.querySelectorAll('[data-row-index]').length,
      lines: p.querySelectorAll('p.origin-left').length,
      settled: p.hasAttribute('data-settled'),
      lens: p.hasAttribute('data-lens'),
      liquid: document.documentElement.classList.contains('liquid-glass'),
      moving: window.__moving(p),
      want: st.mainDrawerState ? (st.lyricsState ? 'side-panel-lyrics' : 'side-panel-queue') : null,
      focus: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName,
      inside: p.contains(document.activeElement),
      fullscreen: window.__cp.player.getState().fullscreen.isFullscreen,
    }
  })
const right = (x) =>
  x.want
    ? x.open && !x.hidden && !x.inert && x.right <= x.width && x.pad === 384 && x.tab === x.want && (x.want.endsWith('queue') ? x.rows > 0 : x.lines > 0) && x.settled === x.liquid
    : !x.open && x.hidden && x.inert && x.pad === 12 && x.tab === null && !x.rows && !x.lines && !x.lens
const click = (id) => win.evaluate((b) => document.querySelector(`[data-testid=${b}]`).click(), id)
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
    window.location.hash = '/library/albums'
  }, songs)
  await sleep(2500)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(900)
    // Keyboard: open with Enter, go in, close with Escape.
    await win.getByTestId('player-queue-button').focus()
    await win.keyboard.press('Enter')
    await sleep(900)
    check(`${theme}: opened from the keyboard, focus still on the button`, (await state()).focus === 'player-queue-button')
    await win.getByTestId('side-panel-lyrics').focus()
    await win.keyboard.press('Escape')
    const now = await state()
    await sleep(700)
    let x = await state()
    check(`${theme}: Escape in the panel closes it and gives the focus back`, right(x) && x.focus === 'player-queue-button', JSON.stringify({ focus: x.focus, open: x.open }))
    check(`${theme}: nothing in it can be reached from the first moment`, now.inert && !now.inside)
    // The close button, with the mouse.
    await win.getByTestId('player-lyrics-button').click()
    await sleep(900)
    await win.locator('aside:has([data-testid=side-panel-queue]) button:has(svg.lucide-x)').first().click()
    await sleep(700)
    x = await state()
    check(`${theme}: closed with its own button: focus on Lyrics' button`, right(x) && x.focus === 'player-lyrics-button', String(x.focus))
    // Focus outside stays outside.
    await click('player-queue-button')
    await sleep(900)
    await win.evaluate(() => {
      const a = document.querySelector('#main-scroll-area a[href]')
      a.dataset.testid = 'outside'
      a.focus()
    })
    await click('player-queue-button')
    await sleep(700)
    x = await state()
    check(`${theme}: focus elsewhere is left alone`, right(x) && x.focus === 'outside', String(x.focus))
    // Escape with the focus outside doesn't close the panel.
    await click('player-queue-button')
    await sleep(900)
    await win.evaluate(() => document.querySelector('[data-testid=outside]').focus())
    await win.keyboard.press('Escape')
    await sleep(500)
    check(`${theme}: Escape elsewhere leaves the panel`, right(await state()) && (await state()).open)
    await click('player-queue-button')
    await sleep(700)

    // Reduced motion half-way.
    for (const dir of ['opening', 'closing']) {
      if (dir === 'closing') {
        await click('player-queue-button')
        await sleep(800)
      }
      await click('player-queue-button')
      await sleep(110)
      await win.emulateMedia({ reducedMotion: 'reduce' })
      const y = await win.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => {
          const p = document.querySelector('[data-testid=side-panel-queue]').closest('aside')
          r({ moving: window.__moving(p), pad: window.__room() })
        }))),
      )
      check(`${theme}: reduced motion while ${dir}: there at once`, y.moving === 0 && right(await state()), JSON.stringify(y))
      if (dir === 'opening') {
        await click('player-queue-button')
        await sleep(100)
        check(`${theme}: reduced motion: closes at once`, right(await state()))
      }
      await win.emulateMedia({ reducedMotion: 'no-preference' })
      await sleep(100)
    }

    // The last one wins, whatever happens in between.
    let seed = theme.length
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n
    let bad = 0
    for (let i = 0; i < 25; i++) {
      const steps = Array.from({ length: 2 + rnd(6) }, () => [['player-queue-button', 'player-lyrics-button', 'side-panel-queue', 'side-panel-lyrics'][rnd(4)], rnd(5) * 35])
      await win.evaluate(async (list) => {
        for (const [id, ms] of list) {
          const el = document.querySelector(`[data-testid=${id}]`)
          if (!el.closest('[inert]')) el.click()
          if (ms) await new Promise((r) => setTimeout(r, ms))
        }
      }, steps)
      await sleep(750)
      const y = await state()
      if (!right(y) || y.moving) {
        bad++
        console.log('      ', JSON.stringify(steps), JSON.stringify(y))
      }
    }
    check(`${theme}: 25 random runs of clicks end in the last one`, bad === 0, `${bad} wrong`)
    // A theme change and a resize during the slide.
    if ((await state()).want) await click((await state()).want === 'side-panel-queue' ? 'player-queue-button' : 'player-lyrics-button')
    await sleep(700)
    const other = theme === 'glass' ? 'liquid-glass' : 'glass'
    await click('player-queue-button')
    await sleep(120)
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), other)
    await sleep(1500)
    check(`${theme} → ${other} during the slide`, right(await state()), JSON.stringify(await state()))
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(1200)
    await click('player-queue-button')
    await sleep(80)
    await setWindowSize(app, [1180, 760])
    await sleep(900)
    check(`${theme}: resized while closing`, right(await state()), JSON.stringify(await state()))
    await setWindowSize(app, [1280, 800])
    await sleep(600)
    // Escape above the panel: the fullscreen player closes, the panel stays.
    await click('player-lyrics-button')
    await sleep(900)
    await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
    await sleep(900)
    await win.keyboard.press('Escape')
    await sleep(900)
    x = await state()
    check(`${theme}: Escape in the fullscreen player closes only that`, !x.fullscreen && right(x) && x.open)
    await click('player-lyrics-button')
    await sleep(700)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack} ${s.errors.join(' | ').slice(0, 900)} ${await win.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => '')}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
