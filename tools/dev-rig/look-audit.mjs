// A look at the main screens with awkward content (0.7.5): long Bulgarian
// titles, a bright, a near-black and a missing cover, in both themes. Saves
// one picture per screen and writes down what can be measured from them:
//   - icon buttons, links and fields without a name;
//   - pointer targets under 24 × 24 px;
//   - text whose contrast with what is really behind it is under 4.5:1
//     (3:1 for large text), measured on the pixels with the text hidden.
// Usage (from tools/dev-rig):
//   perf/xrun.sh node look-audit.mjs <out dir>
//   THEMES=glass,liquid-glass COVERS=bright,dark,missing SIZE2=1440x900
//   ONLY=<regex> SCALE=1.25 ZOOM=1.3 (enlarged text) RIMELIGHT_APP=<app>
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { api, findAlbum, launch, RIG, sleep } from './perf/lib.mjs'

const out = process.argv[2] || path.join(RIG, 'look')
fs.mkdirSync(out, { recursive: true })
const THEMES = (process.env.THEMES || 'glass,liquid-glass').split(',')
const COVERS = (process.env.COVERS || 'bright,dark,missing').split(',')
const SIZE = (process.env.SIZE2 || '1440x900').split('x').map(Number)
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const SCALE = Number(process.env.SCALE || 1)
const ZOOM = Number(process.env.ZOOM || 1)

const png = (pixel, n = 300) => {
  const p = new PNG({ width: n, height: n })
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const c = pixel(x, y)
      p.data.set([c[0], c[1], c[2], 255], (y * n + x) * 4)
    }
  return PNG.sync.write(p)
}
const covers = {
  bright: png((x, y) => (Math.hypot(x - 90, y - 80) < 60 ? [255, 214, 120] : [250, 248, 240])),
  dark: png((x, y) => (Math.hypot(x - 200, y - 200) < 80 ? [16, 18, 34] : [8, 8, 12])),
}
let cover = COVERS[0]
const s = await launch({
  size: SIZE,
  userData: path.join(RIG, `userdata-look-${path.basename(process.env.RIMELIGHT_APP ?? 'live')}`),
  fresh: true,
  args: SCALE === 1 ? [] : [`--force-device-scale-factor=${SCALE}`],
})
const { app, win } = s
await win.route(/\/rest\/getCoverArt/, (route) =>
  cover === 'missing'
    ? route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } })
    : route.fulfill({ status: 200, contentType: 'image/png', body: covers[cover], headers: { 'access-control-allow-origin': '*' } }),
)
const perf = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const titles = ['Късна нощна разходка покрай реката, когато градът вече спи (концертен запис)', 'Велосипед', 'Няма думи – No Words Left (Radio Edit)', 'Б']
const artists = ['Оркестър „Сигнал и Шум“ feat. Alexandra Kowalska-Müller', 'Нощна смяна', 'Щурците & Friends', 'Я']
const queue = perf.map((x, i) => ({ ...x, title: titles[i % 4], artist: artists[i % 4], artists: undefined }))
const album = await findAlbum('Велосипед').catch(() => null)
const big = await findAlbum('Big Album')
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, queue)
const go = async (h, ms = 2200) => {
  await win.evaluate((x) => (window.location.hash = x), h)
  await sleep(ms)
}
const act = (name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
const drawer = async (tab) => {
  await act('closeDrawer')
  if (tab) await act(tab === 'queue' ? 'toggleQueueAction' : 'toggleLyricsAction')
  await sleep(1100)
}
const screens = {
  albums: () => go('/library/albums'),
  album: () => go(`/library/albums/${(album ?? big).id}`),
  songs: () => go('/library/songs'),
  search: async () => {
    await go('/search', 900)
    await win.locator('#main-scroll-area input').first().fill('rig')
    await sleep(1500)
  },
  'queue-panel': async () => {
    await go('/library/albums')
    await drawer('queue')
    await win.locator('aside [data-row-index="1"]').first().hover().catch(() => {})
    await sleep(300)
  },
  'lyrics-panel': () => drawer('lyrics'),
  'fullscreen-lyrics': async () => {
    await drawer(null)
    await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
    await sleep(1600)
  },
  'fullscreen-queue': async () => {
    await win.locator('.cp-fullscreen-drawer button', { hasText: 'Queue' }).first().click()
    await sleep(1200)
  },
  settings: async () => {
    await win.keyboard.press('Escape')
    await sleep(900)
    await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
    await sleep(1200)
  },
}
/** Texts, controls and their boxes, for what is on top and visible. */
const collect = () =>
  win.evaluate(() => {
    const shown = (el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return null
      if (!el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return null
      if (el.closest('[inert], [aria-hidden=true]')) return null
      const x = Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2))
      const y = Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2))
      const top = document.elementFromPoint(x, y)
      return top && (el.contains(top) || top.contains(el)) ? r : null
    }
    const opacity = (el) => {
      let o = 1
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
      return o
    }
    const nameOf = (el) =>
      (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') ?? '').split(' ').map((i) => document.getElementById(i)?.textContent ?? '').join(' ').trim() || el.innerText?.trim() || el.title || el.querySelector('img[alt]')?.alt || el.placeholder || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || el.closest('label')?.textContent || '').trim()
    const controls = [...document.querySelectorAll('button, a[href], input, [role=button], [role=slider], [role=switch], [role=tab]')]
      .map((el) => ({ el, r: shown(el) }))
      .filter((x) => x.r && !x.el.disabled)
      .map(({ el, r }) => ({ tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), id: el.dataset.testid ?? '', name: nameOf(el).slice(0, 40), w: Math.round(r.width), h: Math.round(r.height), icon: el.querySelector('svg')?.getAttribute('class')?.match(/lucide-([\w-]+)/)?.[1] ?? '' }))
    const texts = []
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const n = walk.currentNode
      if (!n.data.trim()) continue
      const el = n.parentElement
      if (!shown(el)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      const r = range.getBoundingClientRect()
      const st = getComputedStyle(el)
      texts.push({ text: n.data.trim().slice(0, 40), x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(r.width, el.getBoundingClientRect().width), h: r.height, color: st.color, size: Number.parseFloat(st.fontSize), weight: Number(st.fontWeight), opacity: opacity(el) })
    }
    return { controls, texts, width: innerWidth, height: innerHeight, dpr: devicePixelRatio }
  })
const lum = (c) => {
  const f = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]
}
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const report = []
for (const theme of THEMES) {
  await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
  for (const c of COVERS) {
    cover = c
    await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
    // Every picture again with this cover.
    await win.reload()
    await win.waitForFunction(() => window.__cp && document.querySelector('[data-testid=player-queue-button]'), null, { timeout: 20000 })
    await sleep(1500)
    await win.evaluate(({ list }) => {
      window.__cp.app.getState().update.setOpenDialog(false)
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 0)
      a.setPlayingState(false)
    }, { list: queue })
    // Ctrl + and the desktop's larger text both arrive as a zoom.
    if (ZOOM !== 1)
      await app.evaluate(({ BrowserWindow, webContents }, z) => webContents.getAllWebContents().map((c) => BrowserWindow.fromWebContents(c)).find(Boolean).webContents.setZoomFactor(z), ZOOM)
    await sleep(1500)
    for (const [name, open] of Object.entries(screens)) {
      if (ONLY && !ONLY.test(name)) continue
      const id = `${theme}-${c}-${name}`
      try {
        await open()
      } catch (e) {
        console.log(`MISSED ${id}: ${String(e).slice(0, 160)}`)
        continue
      }
      await sleep(400)
      const file = path.join(out, `${id}.png`)
      await win.screenshot({ path: file })
      const seen = await collect()
      // The same picture without its text.
      await win.evaluate(() => {
        const st = document.createElement('style')
        st.id = 'no-text'
        st.textContent = '*, *::placeholder { color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important } svg { visibility: hidden !important }'
        document.head.appendChild(st)
      })
      await sleep(250)
      const bare = PNG.sync.read(await win.screenshot())
      await win.evaluate(() => document.getElementById('no-text').remove())
      const k = bare.width / seen.width
      const low = []
      for (const t of seen.texts) {
        const m = t.color.match(/[\d.]+/g)?.map(Number)
        if (!m) continue
        const alpha = (m[3] ?? 1) * t.opacity
        if (alpha < 0.05) continue
        const x0 = Math.floor(t.x * k)
        const y0 = Math.floor(t.y * k)
        const x1 = Math.min(bare.width - 1, Math.ceil((t.x + t.w) * k))
        const y1 = Math.min(bare.height - 1, Math.ceil((t.y + t.h) * k))
        const all = []
        for (let y = y0; y <= y1; y += 2)
          for (let x = x0; x <= x1; x += 3) {
            const i = (y * bare.width + x) * 4
            const bg = [bare.data[i], bare.data[i + 1], bare.data[i + 2]]
            all.push(ratio(lum(bg.map((v, j) => v * (1 - alpha) + m[j] * alpha)), lum(bg)))
          }
        if (!all.length) continue
        all.sort((a, b) => a - b)
        const worst = all[Math.floor(all.length * 0.05)]
        const large = t.size >= 24 || (t.size >= 18.66 && t.weight >= 700)
        if (worst < (large ? 3 : 4.5)) low.push({ text: t.text, ratio: +worst.toFixed(2), size: t.size, alpha: +alpha.toFixed(2), large })
      }
      const unnamed = seen.controls.filter((x) => !x.name)
      const small = seen.controls.filter((x) => (x.w < 24 || x.h < 24) && x.tag !== 'a')
      report.push({ id, unnamed, small, low })
      console.log(`${id}: ${seen.controls.length} controls, ${unnamed.length} unnamed, ${small.length} small, ${seen.texts.length} texts, ${low.length} low contrast`)
    }
  }
}
fs.writeFileSync(path.join(out, 'audit.json'), JSON.stringify(report, null, 1))
if (s.errors.length) console.log(`page errors: ${s.errors.join(' | ').slice(0, 400)}`)
await s.close()
