// The background follows the last song asked for (0.7.5), whatever order the
// covers arrive in: a slow A never comes back over a fast B; twenty quick
// skips end in the last song's colour; a missing or a very slow cover gives
// the app's own background, not somebody else's picture; songs with the same
// picture don't fade. Main window (Glass and Liquid Glass) and fullscreen.
// Every cover here is one plain colour, served by the test.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-backdrop-race.mjs
//   REPORT_ONLY=1 prints without failing (0.7.4).
import path from 'node:path'
import zlib from 'node:zlib'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const crc = (b) => {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}
const png = ([r, g, b]) => {
  const n = 64
  const raw = Buffer.alloc(n * (1 + n * 3))
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) raw.set([r, g, b], y * (1 + n * 3) + 1 + x * 3)
  const chunk = (type, d) => {
    const body = Buffer.concat([Buffer.from(type), d])
    const out = Buffer.alloc(8 + d.length + 4)
    out.writeUInt32BE(d.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), 8 + d.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(n, 0)
  head.writeUInt32BE(n, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const RED = [220, 20, 20]
const GREEN = [20, 200, 20]
const BLUE = [20, 40, 230]

const albums = (await api('getAlbumList2', { type: 'newest', size: 60 })).albumList2.album
const songs = []
for (const a of albums) {
  const song = (await api('getAlbum', { id: a.id })).album.song?.[0]
  if (song?.coverArt && !songs.some((x) => x.coverArt === song.coverArt)) songs.push(song)
  if (songs.length >= 26) break
}
const s = await launch({ size: [1280, 800], userData: path.join(RIG, 'userdata-backdrop-race'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
/** cover id → { rgb, wait, fail } */
const plan = new Map()
const asked = []
const idOf = (url) => new URL(url).searchParams.get('id') ?? ''
await win.route(/\/rest\/getCoverArt/, async (route) => {
  const id = idOf(route.request().url())
  asked.push(id)
  const p = plan.get(id) ?? { rgb: [90, 90, 90] }
  if (p.wait) await sleep(p.wait)
  if (p.fail) await route.fulfill({ status: 404, body: '' }).catch(() => {})
  else await route.fulfill({ status: 200, contentType: 'image/png', body: png(p.rgb), headers: { 'access-control-allow-origin': '*' } }).catch(() => {})
})
// Which colour leads in what is drawn: 'r', 'g', 'b' or '-' (the app's own).
await win.evaluate(() => {
  const name = ([r, g, b]) => {
    const top = Math.max(r, g, b)
    const rest = [r, g, b].sort((x, y) => y - x)[1]
    if (top < 25 || top < rest * 1.8) return '-'
    return top === r ? 'r' : top === g ? 'g' : 'b'
  }
  const c = document.createElement('canvas')
  c.width = c.height = 4
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const mean = (img) => {
    ctx.clearRect(0, 0, 4, 4)
    ctx.drawImage(img, 0, 0, 4, 4)
    const d = ctx.getImageData(0, 0, 4, 4).data
    const m = [0, 0, 0]
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k] / 16
    return m
  }
  const pictures = new Map()
  const of = async (url) => {
    if (!pictures.has(url)) {
      const img = new Image()
      img.src = url
      pictures.set(url, img.decode().then(() => name(mean(img)), () => '-'))
    }
    return pictures.get(url)
  }
  window.__bg = {
    /** The top layer of the window's background. */
    async page() {
      const layers = [...document.querySelectorAll('.animate-backdrop-in, .fixed.-z-10 .bg-cover')]
      const url = layers.at(-1)?.style.backgroundImage.match(/url\("?(.*?)"?\)/)?.[1]
      return { colour: url ? await of(url) : '-', layers: layers.length }
    },
    full() {
      const el = document.querySelector('[data-testid=fullscreen-backdrop]')
      return el ? name(mean(el)) : null
    },
    async watch(ms, full) {
      const seen = []
      const t0 = performance.now()
      while (performance.now() - t0 < ms) {
        await new Promise((r) => setTimeout(r, 40))
        const now = full ? this.full() : (await this.page()).colour
        if (seen.at(-1)?.[0] !== now) seen.push([now, Math.round(performance.now() - t0)])
      }
      return seen
    },
  }
})
const setPlan = (list) => {
  plan.clear()
  for (const [song, p] of list) plan.set(song.coverArt, p)
}
let used = 0
/** New songs every time: covers already loaded would come from memory. */
const take = (n) => {
  const part = songs.slice(used, used + n)
  used += n
  return part
}
const play = (list, i = 0) =>
  win.evaluate(
    ({ list, i }) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(list, i)
      a.setPlayingState(false)
    },
    { list, i },
  )
const next = () => win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
const text = (seen) => seen.map((x) => x.join('@')).join(' ')
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  for (const where of ['glass', 'liquid-glass', 'fullscreen']) {
    const full = where === 'fullscreen'
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), full ? 'glass' : where)
    if (where === 'liquid-glass') await win.evaluate(() => window.__cp.settings.getState().set?.({ backdrop: 'vivid' }) ?? window.__cp.settings.setState({ backdrop: 'vivid' }))
    await sleep(600)
    const see = async () => (full ? win.evaluate(() => window.__bg.full()) : (await win.evaluate(() => window.__bg.page())).colour)
    // Start in green, settled.
    const [g0, a, b, c, d, e] = take(6)
    setPlan([[g0, { rgb: GREEN }], [a, { rgb: RED, wait: 1300 }], [b, { rgb: GREEN }], [c, { rgb: BLUE }], [d, { fail: true }], [e, { rgb: RED, wait: 4500 }]])
    await play([g0, a, b, c, d, e])
    if (full) {
      await sleep(400)
      await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
      await sleep(1200)
    }
    await sleep(1800)
    if ((await see()) !== 'g') console.log('      ', g0.coverArt, asked.join(' '), await win.evaluate(() => JSON.stringify([...document.querySelectorAll('.bg-cover, .animate-backdrop-in')].map((x) => [x.className, x.style.cssText.slice(0, 80)]))))
    check(`${where}: the song's own colour`, (await see()) === 'g', await see())
    // Slow A, then B, then C at once: red is never seen, blue stays.
    await next()
    await sleep(60)
    await next()
    await sleep(120)
    await next()
    let seen = await win.evaluate((f) => window.__bg.watch(3600, f), full)
    check(`${where}: slow A, fast B and C: C, and never A`, seen.at(-1)[0] === 'b' && !seen.some((x) => x[0] === 'r'), text(seen))
    // No cover at all: the app's own background, not C's.
    await next()
    seen = await win.evaluate((f) => window.__bg.watch(3200, f), full)
    check(`${where}: a missing cover: the app's own background`, seen.at(-1)[0] !== 'b', text(seen))
    // One that takes 4.5 s: nobody's picture after 2.5 s, then its own.
    await play([c, e], 0)
    await sleep(1800)
    await next()
    seen = await win.evaluate((f) => window.__bg.watch(7000, f), full)
    const left = seen.find((x) => x[0] !== 'b')
    check(`${where}: a slow cover: the last picture goes after 2.5 s, its own comes`, seen.at(-1)[0] === 'r' && left && left[1] > 2200 && left[1] < 4400, text(seen))
    if (full) await win.keyboard.press('Escape')
    await sleep(700)
  }
  // Twenty quick skips, answers in a random order.
  {
    used = 0
    const list = songs.slice(0, 21)
    let seed = 7
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n
    setPlan(list.map((x, i) => [x, i === 20 ? { rgb: BLUE, wait: 200 } : { rgb: i % 2 ? RED : GREEN, wait: rnd(1500) }]))
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), 'glass')
    await play(list.map((x) => ({ ...x, coverArt: x.coverArt })))
    for (let i = 0; i < 20; i++) {
      await next()
      await sleep(35)
    }
    const seen = await win.evaluate(() => window.__bg.watch(3500, false))
    const end = await win.evaluate(() => window.__bg.page())
    const i = seen.findIndex((x) => x[0] === 'b')
    check('twenty quick skips: the last song, and nothing after it', i >= 0 && i === seen.length - 1, text(seen))
    await sleep(1500)
    check('… no layers left over', (await win.evaluate(() => window.__bg.page())).layers <= 2, `${end.layers}`)
  }
  // Two songs of one album, two cover ids, the same picture: no fade.
  {
    const [x, y] = songs.slice(21, 23)
    setPlan([[x, { rgb: BLUE }], [y, { rgb: BLUE }]])
    await play([x, y])
    await sleep(2200)
    await win.evaluate(() => {
      window.__added = 0
      new MutationObserver((l) => {
        for (const m of l) for (const n of m.addedNodes) if (n.classList?.contains('bg-cover')) window.__added++
      }).observe(document.body, { childList: true, subtree: true })
    })
    await next()
    await sleep(1500)
    const added = await win.evaluate(() => window.__added)
    check('the same picture on the next song: nothing fades', added === 0, `${added} new layers`)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack} ${s.errors.join(' | ').slice(0, 500)}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
