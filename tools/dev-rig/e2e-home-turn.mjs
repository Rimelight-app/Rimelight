// Home's big carousel when its timer turns it (0.8.2,
// src/app/components/home/carousel/turn.ts):
// - The picture is where the arrows (and 0.8.1) would have it, at every moment,
//   also from the last song to the first; hardly a script runs meanwhile.
// - A hand, an arrow or a key in the middle of a turn goes on from where the
//   picture is. The right-hand panel opens, the window changes: it is at rest
//   in its place at once.
// - Behind the fullscreen player it waits, and goes on if it was running.
// - With reduced motion the next song is there at once. Without "loop" it goes
//   back over all of them, without "auto scroll" it doesn't turn.
// The ten seconds are held here, so a turn begins when the script says so.
//
// Usage (from tools/dev-rig, big library): perf/xrun.sh node e2e-home-turn.mjs
// REPORT_ONLY=1 for another version.
import path from 'node:path'
import { launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'}  ${name}${detail !== '' ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const s = await launch({ userData: path.join(RIG, 'userdata-home-turn'), fresh: true })
const { win } = s
const go = async (hash, ms = 1500) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}

/** In the page: the timer in our hand, and where things are. */
await go('/library/artists')
await win.evaluate(() => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const [set, clear] = [window.setTimeout, window.clearTimeout]
  const held = new Map()
  window.setTimeout = (f, ms, ...a) => {
    if (ms !== 10000) return set(f, ms, ...a)
    const id = set(() => {}, 1e8)
    held.set(id, f)
    return id
  }
  window.clearTimeout = (id) => {
    held.delete(id)
    clear(id)
  }
  const T = {}
  window.__turn = T
  T.waiting = () => held.size > 0
  T.now = () => {
    const [id, f] = [...held].at(-1) ?? []
    if (!f) return false
    held.delete(id)
    f()
    return true
  }
  T.view = () => document.querySelector('[data-testid=header-carousel] .cp-carousel-view')
  T.slides = () => [...document.querySelectorAll('[data-testid^=carousel-header-song-]')]
  T.track = () => T.slides()[0].parentElement
  /** Every slide's left edge, from the view's; which one is nearest. */
  T.xs = () => {
    const at = T.view().getBoundingClientRect().left
    return T.slides().map((e) => e.getBoundingClientRect().left - at)
  }
  T.here = () => {
    const xs = T.xs()
    const n = xs.reduce((b, x, i) => (Math.abs(x) < Math.abs(xs[b]) ? i : b), 0)
    return { n, off: Math.abs(xs[n]) }
  }
  T.frame = () => new Promise((r) => requestAnimationFrame(r))
  /** The place of slide `n` in every picture for `ms` after `act`. */
  T.film = async (act, n, ms) => {
    let writes = 0
    const o = new MutationObserver((l) => (writes += l.length))
    o.observe(T.track(), { attributes: true, attributeFilter: ['style'] })
    const from = performance.now()
    act()
    const film = []
    let first
    for (;;) {
      const t = await T.frame()
      first ??= t
      film.push([t - first, T.xs()[n]])
      if (t - first > ms) break
    }
    writes += o.takeRecords().length
    o.disconnect()
    return { film, writes, wait: first - from }
  }
  T.arrow = (which) => document.querySelector(`[data-testid=header-carousel-${which}]`).click()
  T.mouse = (type, x, el = T.slides()[0]) => {
    const b = T.view().getBoundingClientRect()
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'mouseup' ? 0 : 1, clientX: b.left + x, clientY: b.top + 100, view: window }))
  }
  T.key = (key) => document.querySelector('[data-testid=header-carousel-next]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
})
const still = () => sleep(2600)
const here = () => win.evaluate(() => window.__turn.here())
const count = await (async () => {
  await go('/', 3000)
  return win.evaluate(() => window.__turn.slides().length)
})()
/** At rest on slide n (from 0). */
const to = async (n) => {
  for (let i = 0; i < 2 * count && (await here()).n !== n; i++) {
    await win.evaluate(() => window.__turn.arrow('next'))
    await sleep(700)
  }
  await still()
}

try {
  check('Home shows its carousel, and the timer is running', count > 3 && (await win.evaluate(() => window.__turn.waiting())), `${count} songs`)

  // -------------------------------------------------- the same motion
  // In time, not in pixels: when is it where the arrow's picture was? The two
  // curves are 4 ms apart in every film, here and on GitHub. The browser may
  // begin one picture later, too: it waits until the first is painted.
  const APART = 1000 / 60 + 5
  const apart = (a, b) => {
    let most = 0
    for (const [t, x] of a) {
      if (x < 1) continue
      const i = b.findIndex((q) => q[1] <= x)
      if (i < 0) continue
      if (!i) {
        most = Math.max(most, t)
        continue
      }
      const [p, q] = [b[i - 1], b[i]]
      const at = p[0] + ((p[1] - x) / (p[1] - q[1] || 1)) * (q[0] - p[0])
      most = Math.max(most, Math.abs(at - t))
    }
    return most
  }
  const at = (film, ms) => {
    const i = film.findIndex((f) => f[0] >= ms)
    if (i <= 0) return film[0][1]
    const [p, q] = [film[i - 1], film[i]]
    return p[1] + ((ms - p[0]) / (q[0] - p[0])) * (q[1] - p[1])
  }
  for (const [name, n] of [['to the next song', 1], ['from the last song to the first', 0]]) {
    // Three films of each: a computer that is busy for a moment makes one of
    // them late, a wrong motion all of them.
    let byArrow
    let byTimer
    const all = []
    for (let i = 0; i < 3; i++) {
      await to((n + count - 1) % count)
      const a = await win.evaluate((n) => window.__turn.film(() => window.__turn.arrow('next'), n, 1800), n)
      await to((n + count - 1) % count)
      const b = await win.evaluate((n) => window.__turn.film(() => window.__turn.now(), n, 1800), n)
      all.push(apart(b.film, a.film))
      if (all.at(-1) === Math.min(...all)) [byArrow, byTimer] = [a, b]
    }
    const ms = [...all].sort((p, q) => p - q)[1]
    check(`${name}: the timer's picture and the arrow's are at most one picture apart`, ms <= APART, `${all.map((x) => x.toFixed(1)).join(', ')} ms; the first after ${byTimer.wait.toFixed(0)} and ${byArrow.wait.toFixed(0)} ms`)
    console.log(`      px at 0/50/200/400/600/900 ms: timer ${[0, 50, 200, 400, 600, 900].map((t) => at(byTimer.film, t).toFixed(1)).join(' ')}; arrow ${[0, 50, 200, 400, 600, 900].map((t) => at(byArrow.film, t).toFixed(1)).join(' ')}`)
    const back = byTimer.film.filter(([, x], i) => i && x > byTimer.film[i - 1][1] + 0.5).length
    check(`${name}: it comes from the right and never goes back`, byTimer.film[0][1] > 300 && !back, `from ${byTimer.film[0][1].toFixed(0)} px, ${back} steps back`)
    check(`${name}: no script places it for every picture`, byTimer.writes <= 3, `${byTimer.writes} times, the arrow ${byArrow.writes}`)
    await still()
    const end = await here()
    check(`${name}: at rest on it`, end.n === n && end.off < 0.6, JSON.stringify(end))
    check(`${name}: nothing is left behind`, await win.evaluate(() => window.__turn.slides().every((e) => !e.style.translate) && !window.__turn.track().getAnimations().length))
  }

  // -------------------------------------------------- in the middle of it
  /** Turns, waits, does `act` in one go and says where everything was and is. */
  const interrupt = (wait, act) =>
    win.evaluate(
      async ([wait, act]) => {
        const T = window.__turn
        T.now()
        await T.frame()
        await new Promise((r) => setTimeout(r, wait))
        const last = T.xs()
        await T.frame()
        // What can be seen, in the order it stands there.
        const seen = () => {
          const w = T.view().clientWidth
          return T.xs().map((x, i) => [i, x]).filter(([, x]) => x > -w && x < w).sort((a, b) => a[1] - b[1])
        }
        const before = seen()
        const speed = before.map(([i, x]) => x - last[i])[0]
        if (act.mouse) T.mouse('mousedown', 600)
        if (act.arrow) T.arrow(act.arrow)
        if (act.key) T.key(act.key)
        const after = seen()
        // Then every picture for a moment.
        const n = before.at(-1)[0]
        const film = []
        for (let i = 0; i < 12; i++) {
          await T.frame()
          film.push(T.xs()[n])
        }
        return { before, after, film, n, speed }
      },
      [wait, act],
    )
  const same = (r) =>
    r.before.length === r.after.length && r.before.every(([i, x], k) => r.after[k][0] === i && Math.abs(r.after[k][1] - x) < 1)
  const show = (l) => l.map(([i, x]) => `${i + 1} at ${x.toFixed(1)}`).join(', ')
  for (const [where, from] of [['a turn', 2], ['the turn from the last to the first', count - 1]]) {
    for (const wait of [60, 220]) {
      const next = (from + 1) % count
      const name = `${where}, after ${wait} ms`
      // By hand.
      await to(from)
      let r = await interrupt(wait, { mouse: true })
      check(`${name}: a hand takes hold of it where it is`, r.before.length === 2 && same(r), `${show(r.before)} → ${show(r.after)}`)
      check(`${name}: and it stays there`, r.film.every((x) => Math.abs(x - r.after.at(-1)[1]) < 1), r.film.map((x) => x.toFixed(0)).join(' '))
      const drag = await win.evaluate(async (n) => {
        const T = window.__turn
        const x0 = T.xs()[n]
        for (let i = 1; i <= 10; i++) {
          T.mouse('mousemove', 600 - 4 * i)
          await T.frame()
        }
        for (let i = 0; i < 12; i++) await T.frame()
        const x1 = T.xs()[n]
        T.mouse('mouseup', 560)
        return x1 - x0
      }, r.n)
      check(`${name}: it follows the hand`, Math.abs(drag + 40) < 4, `${drag.toFixed(1)} px for 40`)
      await still()
      let end = await here()
      check(`${name}: let go, it comes to rest on a song`, end.off < 0.6 && [from, next, (next + 1) % count].includes(end.n), JSON.stringify(end))
      check(`${name}: the hand has stopped the timer, as always`, !(await win.evaluate(() => window.__turn.waiting())))
      // The hand stopped the timer: Home again.
      await go('/library/artists', 700)
      await go('/', 2500)

      for (const [what, act, want] of [
        ['Next', { arrow: 'next' }, (next + 1) % count],
        ['Previous', { arrow: 'prev' }, from],
        ['the right arrow key', { key: 'ArrowRight' }, (next + 1) % count],
        ['the left arrow key', { key: 'ArrowLeft' }, from],
      ]) {
        if (act.arrow === 'prev') act.arrow = 'previous'
        await to(from)
        r = await interrupt(wait, act)
        check(`${name}, ${what}: from where the picture is`, r.before.length === 2 && same(r), `${show(r.before)} → ${show(r.after)}`)
        // On with the speed it had: neither standing still nor jumping.
        const first = r.film.slice(0, 3).map((x, i) => x - (i ? r.film[i - 1] : r.after.at(-1)[1]))
        const most = Math.max(...first.map(Math.abs))
        check(`${name}, ${what}: no jump in the next pictures`, most < Math.abs(r.speed) * 3 + 160, `${r.speed.toFixed(0)} px a picture before, then ${first.map((x) => x.toFixed(0)).join(' ')}`)
        await still()
        end = await here()
        check(`${name}, ${what}: it ends on the right song`, end.n === want && end.off < 0.6, `${JSON.stringify(end)}, wanted ${want}`)
      }
    }
  }

  // -------------------------------------------------- the page changes
  await win.evaluate(async () => {
    const { app, player } = window.__cp
    const r = await fetch(`${app.getState().data.url}/rest/getRandomSongs?u=admin&p=test1234&v=1.16.1&c=e2e&f=json&size=8`)
    const { song } = (await r.json())['subsonic-response'].randomSongs
    player.getState().actions.setSongList(song, 0)
    player.getState().actions.setPlayingState(false)
  })
  await sleep(1200)
  for (const [name, from] of [['a turn', 3], ['the turn from the last to the first', count - 1]]) {
    for (const what of ['opens', 'closes']) {
      await to(from)
      const worst = await win.evaluate(async () => {
        const T = window.__turn
        T.now()
        await new Promise((r) => setTimeout(r, 120))
        document.querySelector('[data-testid=player-queue-button]').click()
        // The slide's start takes a few pictures; from the re-measure on it stands.
        await new Promise((r) => setTimeout(r, 900))
        let off = 0
        for (let i = 0; i < 30; i++) {
          await T.frame()
          off = Math.max(off, T.here().off)
        }
        return off
      })
      const end = await here()
      check(`the panel ${what} during ${name}: it is in its place, on the new song`, worst < 1.5 && end.n === (from + 1) % count && end.off < 0.6, `off by ${worst.toFixed(1)} px, song ${end.n + 1}`)
      check(`the panel ${what} during ${name}: nothing is left behind`, await win.evaluate(() => window.__turn.slides().every((e) => !e.style.translate)))
    }
  }

  // -------------------------------------------------- behind the fullscreen player
  const fullscreen = async (open) => {
    await win.evaluate((o) => window.__cp.player.getState().fullscreen.setIsFullscreen(o), open)
    await sleep(1200)
  }
  await to(1)
  const waiting = () => win.evaluate(() => window.__turn.waiting())
  check('before the fullscreen player opens, the timer is running', await waiting())
  await fullscreen(true)
  check('behind the fullscreen player the timer has stopped', !(await waiting()))
  // The window gets another size there: the carousel is measured again.
  await setWindowSize(s.app, [1380, 900])
  await sleep(1500)
  check('also after the window got another size', !(await waiting()))
  await fullscreen(false)
  check('afterwards it goes on', await waiting())
  await win.evaluate(() => {
    window.__turn.mouse('mousedown', 600)
    window.__turn.mouse('mouseup', 600)
  })
  await still()
  check('a hand has stopped it', !(await waiting()))
  await fullscreen(true)
  await fullscreen(false)
  check('then it stays stopped after the fullscreen player, too', !(await waiting()))
  await fullscreen(true)
  await go('/library/artists', 700)
  await go('/', 2500)
  check('Home opened behind the player: it waits', !(await waiting()))
  await fullscreen(false)
  check('and begins when the player closes', await waiting())

  // -------------------------------------------------- settings
  await win.evaluate(() => window.__cp.effects.getState().setReduceEffects(true))
  await to(1)
  const quick = await win.evaluate(() => window.__turn.film(() => window.__turn.now(), 2, 500))
  check('reduced motion: the next song is there at once', quick.film.every(([, x]) => Math.abs(x) < 0.6), quick.film.slice(0, 4).map(([, x]) => x.toFixed(0)).join(' '))
  await win.evaluate(() => window.__cp.effects.getState().setReduceEffects(false))
  await win.evaluate(() => window.__cp.app.getState().pages.setHomeLoopEnabled(false))
  await sleep(1500)
  await to(count - 1)
  const over = await win.evaluate(() => window.__turn.film(() => window.__turn.now(), 0, 1800))
  check('without loop: from the last one back over all of them', over.film[0][1] < -1000 && over.film.every(([, x], i) => !i || x >= over.film[i - 1][1] - 0.5), `from ${over.film[0][1].toFixed(0)} px`)
  await still()
  check('without loop: at rest on the first', (await here()).n === 0 && (await here()).off < 0.6)
  await win.evaluate(() => {
    window.__cp.app.getState().pages.setHomeLoopEnabled(true)
    window.__cp.app.getState().pages.setHomeAutoScrollEnabled(false)
  })
  await sleep(1500)
  check('without auto scroll no timer runs', !(await waiting()))
  await fullscreen(true)
  await fullscreen(false)
  check('also not after the fullscreen player', !(await waiting()))
  await win.evaluate(() => window.__cp.app.getState().pages.setHomeAutoScrollEnabled(true))
  await sleep(1500)

  // A click on a title in the middle of a turn still opens it.
  await to(1)
  const went = await win.evaluate(async () => {
    const T = window.__turn
    T.now()
    await new Promise((r) => setTimeout(r, 250))
    const link = T.slides()[2].querySelector('h1').closest('a')
    T.mouse('mousedown', 600, link)
    T.mouse('mouseup', 600, link)
    link.click()
    await new Promise((r) => setTimeout(r, 1200))
    return window.location.hash
  })
  check('a click on the title in the middle of a turn opens the album', /albums\//.test(went), went)
} catch (e) {
  check('ran to its end', false, String(e.stack ?? e).slice(0, 400))
}
check('no error on the way', s.errors.length === 0, s.errors.join(' | '))
await s.close()
console.log(`\n${failed ? `${failed} failed` : 'all passed'}`)
process.exit(failed ? 1 : 0)
