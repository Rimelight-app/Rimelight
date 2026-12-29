// Settings → About (0.6.7) and Version history above it (0.8.2: every version
// of the list, the installed one marked, both kinds of links, no request). About
// is last, after Version history; the
// page shows the version, server (or Offline), licence and engine; Copy debug
// info; Website (0.6.8); the icon is build/icon.svg in every theme (0.6.8);
// the user menu's About and the app menu's About open it; and the glass
// check: every card on About has the same computed style as the cards on
// Privacy & Security, nothing on the page is opaque but the buttons and the
// icon, text contrast over a bright cover >= 4.5:1. Screenshots over a bright,
// a dark and a busy cover, Reduce effects off and on, Glass and One Dark,
// next to the same shots of Privacy & Security.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-about.mjs [shots dir]
//   OLD_APP=<0.6.6 build dir>: first runs 0.6.6 on the same profile with
//   Settings left on Privacy & Security, then opens it with this build.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { api, findAlbum, launch, RIG, repo, sleep } from './perf/lib.mjs'

const shots = process.argv[2] || path.join(RIG, 'shots', 'about')
fs.mkdirSync(shots, { recursive: true })
const userData = path.join(RIG, 'userdata-about')
const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

// ---- covers (served for every getCoverArt request) ----
function png(w, h, pixel) {
  const p = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y)
      const i = (y * w + x) * 4
      p.data[i] = r
      p.data[i + 1] = g
      p.data[i + 2] = b
      p.data[i + 3] = 255
    }
  return PNG.sync.write(p)
}
const palette = [[255, 255, 255], [0, 0, 0], [255, 40, 40], [255, 220, 0], [0, 160, 255], [0, 200, 90], [255, 0, 200]]
const covers = {
  bright: png(300, 300, () => [246, 245, 240]),
  dark: png(300, 300, () => [14, 14, 20]),
  busy: png(300, 300, (x, y) => palette[(Math.floor(x / 23) * 7 + Math.floor(y / 17) * 3) % palette.length]),
}
let cover = 'bright'

// ---- 0.6.6 first (optional) ----
fs.rmSync(userData, { recursive: true, force: true })
if (process.env.OLD_APP) {
  const old = await launch({ userData, appDir: process.env.OLD_APP })
  await old.win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('privacy')
    st.setOpenDialog(true)
  })
  await sleep(1500)
  await old.close()
}

const s = await launch({ userData })
const { app, win } = s
await win.route(/\/rest\/getCoverArt/, (route) =>
  route.fulfill({ status: 200, contentType: 'image/png', body: covers[cover] }),
)
// External links: record instead of opening a browser.
await app.evaluate(({ shell }) => {
  globalThis.__opened = []
  shell.openExternal = async (url) => {
    globalThis.__opened.push(url)
  }
})

const dialog = win.locator('[role="dialog"].cp-settings-dialog')
async function openSettings(page) {
  await win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(900)
}
async function closeSettings() {
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(600)
}
const sidebarLabels = () =>
  dialog.locator('[data-sidebar="menu-button"]').evaluateAll((els) => els.map((e) => e.textContent.trim()))
const currentPage = () => win.evaluate(() => window.__cp.app.getState().settings.currentPage)
const isOpen = () => win.evaluate(() => window.__cp.app.getState().settings.openDialog)

async function playWithCover(name) {
  cover = name
  // A different album each time, so the backdrop loads the cover again.
  const album = await findAlbum({ bright: 'Cold Harbour', dark: 'Neon Tides', busy: 'Paper Lanterns' }[name])
  await win.evaluate((h) => {
    window.location.hash = h
  }, `/library/albums/${album.id}`)
  await sleep(2000)
  await win.getByRole('button', { name: /^(Play all|Pause)$/ }).first().click()
  await sleep(1500)
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  await sleep(2500) // backdrop cross-fade
}

// ---- the entry and the page ----
if (process.env.OLD_APP) {
  await t('a 0.6.6 profile (Settings left on Privacy & Security) opens Settings and About', async () => {
    await openSettings('privacy')
    assert(await dialog.isVisible(), 'Settings did not open')
    await dialog.locator('[data-sidebar="menu-button"]', { hasText: 'About' }).click()
    await sleep(800)
    assert(await win.locator('[data-testid="about-page"]').isVisible(), 'About page missing')
    await closeSettings()
  })
}

await playWithCover('dark')
await openSettings('appearance')

await t('About is the last entry, Version history right above it', async () => {
  const labels = await sidebarLabels()
  assert(labels.at(-1) === 'About', `last is ${labels.at(-1)} (${labels.join(', ')})`)
  assert(labels.at(-2) === 'Version history', `before it: ${labels.at(-2)}`)
  assert(labels.at(-3) === 'Privacy & Security', `before that: ${labels.at(-3)}`)
})

// ---- Version history ----
const HISTORY = JSON.parse(fs.readFileSync(path.join(repo, 'src/data/version-history.json'), 'utf8'))
const history = win.locator('[data-testid="history-page"]')
const rows = () =>
  history.locator('[role="listitem"]').evaluateAll((els) => els.map((e) => ({ id: e.dataset.testid, text: [...e.querySelectorAll('p')].map((p) => p.textContent), all: e.textContent })))
const everyVersion = async () => {
  const list = await rows()
  assert(list.map((r) => r.id).join() === HISTORY.map((v) => `history-${v.version}`).join(), `${list.length} rows for ${HISTORY.length} versions`)
  for (const [i, v] of HISTORY.entries()) {
    const date = v.date && new Date(`${v.date}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'medium' })
    assert(list[i].text.join('|') === [v.version, date, ...v.points].filter(Boolean).join('|'), `${v.version}: ${list[i].text.join('|')}`)
  }
}
await t('Version history: every version, newest first, with its date and points; no request', async () => {
  const asked = []
  const listen = (r) => /^https?:/.test(r.url()) && asked.push(r.url())
  win.on('request', listen)
  await dialog.locator('[data-sidebar="menu-button"]', { hasText: 'Version history' }).click()
  await sleep(1000)
  win.off('request', listen)
  await everyVersion()
  assert(!asked.length, asked.join(', '))
})
await t('Version history: only the installed version is marked', async () => {
  const marked = (await rows()).filter((r) => r.all.includes('Installed')).map((r) => r.id)
  assert(marked.join() === `history-${version}`, marked.join())
})
await t('Version history: ClearPlay is said once, right before 0.6.1', async () => {
  const lines = (await history.innerText()).split('\n').filter(Boolean)
  const said = lines.flatMap((l, i) => (l === 'Up to version 0.6.1 Rimelight was called ClearPlay.' ? i : []))
  assert(said.length === 1 && lines[said[0] + 1] === '0.6.1', `${said} ${lines[said[0] + 1]}`)
})
await t('Version history: the idea links to its author, the last line to all releases', async () => {
  const credited = HISTORY.filter((v) => v.credit)
  assert(credited.length >= 2, `${credited.length} credits`)
  for (const v of credited) {
    const link = win.locator(`[data-testid="history-${v.version}"] a`)
    assert((await link.innerText()) === `Idea by @${v.credit}`, await link.innerText())
    await link.click()
    await sleep(500)
    const opened = await app.evaluate(() => globalThis.__opened)
    assert(opened.at(-1) === `https://github.com/${v.credit}`, JSON.stringify(opened))
  }
  await win.locator('[data-testid="history-changelog"]').click()
  await sleep(500)
  const opened = await app.evaluate(() => globalThis.__opened)
  assert(opened.at(-1) === 'https://github.com/Rimelight-app/Rimelight/releases', JSON.stringify(opened))
})

await t('clicking About shows the page, its name large at the top', async () => {
  await dialog.locator('[data-sidebar="menu-button"]', { hasText: 'About' }).click()
  await sleep(800)
  assert((await currentPage()) === 'about', 'page not about')
  const h2 = await dialog.locator('header h2').textContent()
  assert(h2 === 'About', `heading ${h2}`)
})

// Whichever this server is (0.8.2: two of them are checked).
const serverIs = (await api('ping')).serverVersion
const text = (id) => win.locator(`[data-testid="${id}"]`).textContent()
await t('version', async () => assert((await text('about-version')) === `Version ${version}`, await text('about-version')))
await t('server line (rig)', async () => {
  await sleep(1500)
  const v = await text('about-server')
  assert(/^0\.\d+\.\d+ \(\w+\)$/.test(serverIs) && v === `Navidrome ${serverIs} · API 1.16.1`, `${v} for ${serverIs}`)
})
await t('licence line from LICENSE.txt', async () => {
  const v = await text('about-licence')
  assert(v === 'MIT licence · Copyright (c) 2026 Victor Alves', v)
})
await t('engine: built-in (this session)', async () => assert((await text('about-engine')) === 'Built-in', await text('about-engine')))

await t('View on GitHub opens the repo through the safe external path', async () => {
  await win.locator('[data-testid="about-github"]').click()
  await sleep(800)
  const opened = await app.evaluate(() => globalThis.__opened)
  assert(opened.at(-1) === 'https://github.com/Rimelight-app/Rimelight', JSON.stringify(opened))
})

await t('Website (next to View on GitHub) opens the site through the safe external path', async () => {
  const order = await win
    .locator('[data-testid="about-page"] a, [data-testid="about-page"] button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
  assert(order.indexOf('about-website') === order.indexOf('about-github') + 1, `order ${order.join(', ')}`)
  assert((await text('about-website')) === 'Website', await text('about-website'))
  assert((await win.locator('[data-testid="about-website"] svg.lucide-globe').count()) === 1, 'no globe icon')
  await win.locator('[data-testid="about-website"]').click({ timeout: 3000 })
  await sleep(800)
  const opened = await app.evaluate(() => globalThis.__opened)
  assert(opened.at(-1) === 'https://rimelight-app.github.io/Rimelight/', JSON.stringify(opened))
})

await t('Website has the same style and size as View on GitHub', async () => {
  await win.mouse.move(2, 400) // not hovering either
  await sleep(400)
  const style = (id) =>
    win.locator(`[data-testid="${id}"]`).evaluate((el) => {
      const c = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      const icon = el.querySelector('img, svg').getBoundingClientRect()
      return {
        height: r.height,
        top: Math.round(r.top),
        icon: [icon.width, icon.height],
        ...Object.fromEntries(
          ['backgroundColor', 'color', 'fontSize', 'fontWeight', 'borderRadius', 'paddingLeft', 'paddingRight', 'gap', 'backdropFilter', 'boxShadow'].map((k) => [k, c[k]]),
        ),
      }
    })
  const a = await style('about-github')
  const b = await style('about-website')
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
})

// The icon at the top: the app's real icon (build/icon.svg) in every theme.
// Draws build/icon.svg itself (as an <img>) over the icon, same place and
// size, and compares the two screenshots inside the rounded square.
const iconSvg = fs.readFileSync(path.join(repo, 'build/icon.svg'), 'utf8')
async function iconDiff() {
  const icon = win.locator('[data-testid="about-icon"]')
  const box = await icon.boundingBox({ timeout: 3000 })
  const clip = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }
  const app = PNG.sync.read(await win.screenshot({ clip }))
  await win.evaluate(([svg, c]) => {
    const img = document.createElement('img')
    img.id = '__ref_icon'
    img.src = `data:image/svg+xml;base64,${btoa(svg)}`
    Object.assign(img.style, { position: 'fixed', left: `${c.x}px`, top: `${c.y}px`, width: `${c.width}px`, height: `${c.height}px`, zIndex: 2147483647, pointerEvents: 'none' })
    document.body.appendChild(img)
  }, [iconSvg, clip])
  await sleep(200)
  const ref = PNG.sync.read(await win.screenshot({ clip }))
  await win.evaluate(() => document.getElementById('__ref_icon')?.remove())
  // Inside the rounded square only (its corners are transparent and show
  // whatever is behind them).
  let max = 0
  const m = Math.ceil(clip.width * 0.12)
  for (let y = m; y < clip.height - m; y++)
    for (let x = m; x < clip.width - m; x++) {
      const i = (y * clip.width + x) * 4
      for (let k = 0; k < 3; k++) max = Math.max(max, Math.abs(app.data[i + k] - ref.data[i + k]))
    }
  return { max, size: clip.width }
}
const themeIds = fs
  .readFileSync(path.join(repo, 'src/types/themeContext.ts'), 'utf8')
  .match(/= '[a-z-]+'/g)
  .map((x) => x.slice(3, -1))
  .filter((x) => x !== 'dark')
const iconReport = []
for (const th of themeIds) {
  await win.evaluate((x) => window.__cp.theme.getState().setTheme(x), th)
  await sleep(400)
  await t(`About icon = build/icon.svg: ${th}`, async () => {
    const d = await iconDiff()
    iconReport.push({ theme: th, ...d })
    if (th === 'glass' || th === 'liquid-glass') {
      const box = await win.locator('[data-testid="about-icon"]').boundingBox()
      await win.screenshot({ path: path.join(shots, `icon-${th}.png`), clip: { x: box.x - 16, y: box.y - 16, width: 420, height: box.height + 32 } })
    }
    assert(d.size === 56, `size ${d.size}`)
    assert(d.max <= 8, `max channel difference ${d.max}`)
  })
}
await win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
await sleep(400)
fs.writeFileSync(path.join(shots, 'icon.json'), JSON.stringify(iconReport, null, 1))

let debugText = ''
await t('Copy debug info: the text on the clipboard, "Copied" for 2 s', async () => {
  await app.evaluate(({ clipboard }) => clipboard.writeText(''))
  await win.locator('[data-testid="about-copy"]').click()
  await sleep(300)
  assert((await text('about-copy')) === 'Copied', await text('about-copy'))
  debugText = await app.evaluate(({ clipboard }) => clipboard.readText())
  const lines = debugText.split('\n')
  assert(lines[0] === `Rimelight ${version}`, lines[0])
  assert(/^Electron \S+ · Chromium \S+ · Node \S+$/.test(lines[1]), lines[1])
  assert(lines[2].startsWith(`OS: Linux x64 `), lines[2])
  assert(lines[3] === 'Engine: built-in', lines[3])
  assert(lines[4] === `Server: Navidrome ${serverIs} (API 1.16.1)`, `${lines[4]} for ${serverIs}`)
  for (const secret of ['admin', 'test1234', '127.0.0.1', '4533', os.hostname(), os.homedir(), RIG])
    assert(!debugText.includes(secret), `contains ${secret}`)
  await sleep(2100)
  assert((await text('about-copy')) === 'Copy debug info', 'label did not come back')
})
fs.writeFileSync(path.join(shots, 'debug-info.txt'), `${debugText}\n`)

// ---- glass check ----
const cardStyles = (scope) =>
  win.evaluate((sel) => {
    const cards = [...document.querySelectorAll(`${sel} .glass-panel`)]
    return cards.map((c) => {
      const cs = getComputedStyle(c)
      return {
        cls: c.className,
        bg: cs.backgroundColor,
        border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
        radius: cs.borderTopLeftRadius,
        shadow: cs.boxShadow,
        blur: cs.backdropFilter,
      }
    })
  }, scope)
const opaque = () =>
  win.evaluate(() => {
    const out = []
    for (const el of document.querySelectorAll('[data-testid="about-page"], [data-testid="about-page"] *')) {
      if (el.closest('a, button, svg')) continue
      const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/)
      const parts = m ? m[1].split(/[ ,/]+/).filter(Boolean) : []
      const alpha = parts.length === 4 ? Number(parts[3]) : 1
      if (m && alpha >= 1 && parts.slice(0, 3).some(() => true) && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
        out.push(`${el.tagName}.${el.className}`)
    }
    return out
  })

async function glassCheck(label) {
  await openSettings('privacy')
  const ref = await cardStyles('[role="dialog"]')
  await openSettings('about')
  const mine = await cardStyles('[data-testid="about-page"]')
  assert(ref.length > 0 && mine.length === 2, `cards: privacy ${ref.length}, about ${mine.length}`)
  for (const c of mine) {
    const r = ref[0]
    for (const k of ['cls', 'bg', 'border', 'radius', 'shadow', 'blur'])
      assert(c[k] === r[k], `${label}: ${k} differs: about "${c[k]}" vs privacy "${r[k]}"`)
  }
  const o = await opaque()
  assert(o.length === 0, `${label}: opaque: ${o.join(', ')}`)
}

// Contrast: each text's colour (composited) against the pixels behind it,
// taken from a shot with the text made transparent.
async function contrast() {
  const boxes = await win.evaluate(() => {
    const els = [...document.querySelectorAll('[data-testid="about-page"] :is(h3, p, span)')].filter(
      (e) => e.childElementCount === 0 && e.textContent.trim() && !e.closest('a, button'),
    )
    return els.map((e) => {
      const r = e.getBoundingClientRect()
      return { text: e.textContent.trim().slice(0, 40), color: getComputedStyle(e).color, x: r.x, y: r.y, w: r.width, h: r.height }
    })
  })
  await win.addStyleTag({ content: '[data-testid="about-page"] :is(h3,p,span){color:transparent!important}' })
  await sleep(300)
  const img = PNG.sync.read(await win.screenshot())
  await win.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('color:transparent!important') && s.remove()))
  const dpr = img.width / (await win.evaluate(() => window.innerWidth))
  const lum = ([r, g, b]) => {
    const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const res = []
  for (const b of boxes) {
    let worst = Infinity
    const [cr, cg, cb, ca = 1] = b.color.match(/[\d.]+/g).map(Number)
    for (let y = Math.floor(b.y * dpr); y < (b.y + b.h) * dpr; y += 2)
      for (let x = Math.floor(b.x * dpr); x < (b.x + b.w) * dpr; x += 2) {
        const i = (y * img.width + x) * 4
        const bg = [img.data[i], img.data[i + 1], img.data[i + 2]]
        const fg = [cr * ca + bg[0] * (1 - ca), cg * ca + bg[1] * (1 - ca), cb * ca + bg[2] * (1 - ca)]
        const [l1, l2] = [lum(fg), lum(bg)].sort((a, c) => c - a)
        worst = Math.min(worst, (l1 + 0.05) / (l2 + 0.05))
      }
    res.push({ text: b.text, ratio: Math.round(worst * 100) / 100 })
  }
  return res
}

async function shotPair(name) {
  for (const page of ['about', 'privacy']) {
    await openSettings(page)
    await win.mouse.move(2, 400)
    await sleep(500)
    await win.screenshot({ path: path.join(shots, `${name}-${page}.png`) })
  }
}

const setTheme = (th) => win.evaluate((x) => window.__cp.theme.getState().setTheme(x), th)
const setReduce = (on) => win.evaluate((x) => window.__cp.effects.getState().setReduceEffects(x), on)
const contrastReport = []

for (const theme of process.env.SKIP_GLASS ? [] : ['glass', 'liquid-glass']) {
  await setTheme(theme)
  for (const c of ['bright', 'dark', 'busy']) {
    await closeSettings()
    await playWithCover(c)
    for (const reduce of [false, true]) {
      await setReduce(reduce)
      await sleep(500)
      const label = `${theme}-${c}-${reduce ? 'reduced' : 'effects'}`
      await t(`glass check: ${label}`, () => glassCheck(label))
      await shotPair(label)
      if (c === 'bright') {
        await openSettings('about')
        const r = await contrast()
        contrastReport.push({ label, r })
        await t(`contrast over the bright cover >= 4.5:1: ${label}`, async () => {
          const low = r.filter((x) => x.ratio < 4.5)
          assert(low.length === 0, low.map((x) => `${x.text} ${x.ratio}`).join('; '))
        })
      }
    }
  }
}
await setTheme('glass')
await setReduce(false)
fs.writeFileSync(path.join(shots, 'contrast.json'), JSON.stringify(contrastReport, null, 1))

// ---- the two menus ----
await t("the user menu's About opens Settings → About", async () => {
  await openSettings('privacy')
  await closeSettings()
  await win.locator('.user-dropdown-trigger').click()
  await sleep(500)
  await win.getByRole('menuitem', { name: 'About' }).click()
  await sleep(900)
  assert((await isOpen()) && (await currentPage()) === 'about', `${await isOpen()} ${await currentPage()}`)
  assert(await win.locator('[data-testid="about-page"]').isVisible(), 'page not shown')
})

// ---- offline ----
// (with the server stopped the app logs its failed requests: expected)
const errorsBeforeOffline = s.errors.length
await t('server: "Offline" with the rig stopped', async () => {
  await closeSettings()
  execSync('pkill -x navidrome || true', { stdio: 'ignore' })
  await sleep(1000)
  await openSettings('about')
  let v = ''
  for (let i = 0; i < 20 && v !== 'Offline'; i++) {
    await sleep(500)
    v = await text('about-server')
  }
  assert(v === 'Offline', v)
  await win.mouse.move(2, 400)
  await win.screenshot({ path: path.join(shots, 'offline-about.png') })
  await win.locator('[data-testid="about-copy"]').click()
  await sleep(300)
  const d = await app.evaluate(({ clipboard }) => clipboard.readText())
  assert(d.split('\n').at(-1) === 'Server: offline', d)
})
await t('Version history without the server: the same list', async () => {
  await openSettings('history')
  await everyVersion()
})
execSync(path.join(repo, 'tools/dev-rig/navidrome.sh'), { stdio: 'ignore' })
await openSettings('about')
await sleep(1500)
await win.mouse.move(2, 400)
await win.screenshot({ path: path.join(shots, 'online-about.png') })

await t('no page errors (besides the failed requests while offline)', async () => {
  const bad = [
    ...s.errors.slice(0, errorsBeforeOffline),
    ...s.errors.slice(errorsBeforeOffline).filter((e) => !/Failed to fetch|ERR_CONNECTION_REFUSED/.test(e)),
  ]
  assert(bad.length === 0, bad.join(' | '))
})
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
