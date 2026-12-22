// The Library tabs' highlight sits evenly in the bar (0.7.5): its corners
// share their centres with the bar's, on every tab, at 100, 125 and 150 %.
// Also: the bar and the labels are where 0.7.4 had them (REF=<json> written
// by an earlier run with OUT=<json>), and the keyboard can reach every tab.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-library-tabs.mjs
//   SCALE=1.25 SHOTS=<dir> OUT=<json> REF=<json> REPORT_ONLY=1
import fs from 'node:fs'
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const SCALE = Number(process.env.SCALE || 1)
const s = await launch({
  size: [1280, 800],
  userData: path.join(RIG, `userdata-library-tabs-${SCALE}`),
  fresh: true,
  args: SCALE === 1 ? [] : [`--force-device-scale-factor=${SCALE}`],
})
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const ref = process.env.REF ? JSON.parse(fs.readFileSync(process.env.REF, 'utf8')) : null
const saved = {}
const measure = () =>
  win.evaluate(() => {
    const link = [...document.querySelectorAll('a[href*="/library/"]')].find((a) => /Albums/.test(a.innerText) && a.parentElement.querySelectorAll('a').length >= 5)
    const bar = link.parentElement
    const b = bar.getBoundingClientRect()
    const st = getComputedStyle(bar)
    return {
      bar: { x: b.x, y: b.y, w: b.width, h: b.height, r: Number.parseFloat(st.borderTopLeftRadius), border: Number.parseFloat(st.borderLeftWidth) },
      tabs: [...bar.querySelectorAll('a')].map((a) => {
        const r = a.getBoundingClientRect()
        const c = getComputedStyle(a)
        return { name: a.innerText.trim(), x: r.x, y: r.y, w: r.width, h: r.height, r: Math.min(Number.parseFloat(c.borderTopLeftRadius), r.height / 2), current: a.getAttribute('aria-current'), bg: c.backgroundColor }
      }),
    }
  })
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await win.evaluate(() => (window.location.hash = '/library/albums'))
    await sleep(2500)
    const m = await measure()
    saved[theme] = m
    const n = m.tabs.length
    check(`${theme}: six tabs`, n === 6, m.tabs.map((t) => t.name).join(', '))
    const inset = { left: m.tabs[0].x - m.bar.x, right: m.bar.x + m.bar.w - (m.tabs[n - 1].x + m.tabs[n - 1].w), top: m.tabs[0].y - m.bar.y, bottom: m.bar.y + m.bar.h - (m.tabs[0].y + m.tabs[0].h) }
    // Same centre: the outer radius is the inner one plus the gap.
    const outer = Math.min(m.bar.r, m.bar.h / 2)
    const wedge = m.tabs.map((t) => outer - t.r - inset.top)
    check(`${theme}: every highlight's corner has the bar's centre`, wedge.every((w) => Math.abs(w) <= 0.51), `bar ${outer.toFixed(1)}, tabs ${[...new Set(m.tabs.map((t) => t.r.toFixed(1)))].join('/')}, gap ${JSON.stringify(Object.fromEntries(Object.entries(inset).map(([k, v]) => [k, +v.toFixed(2)])))}`)
    if (ref) {
      const was = ref[theme]
      const moved = m.tabs.map((t, i) => Math.max(Math.abs(t.x - was.tabs[i].x), Math.abs(t.y - was.tabs[i].y), Math.abs(t.w - was.tabs[i].w), Math.abs(t.h - was.tabs[i].h)))
      check(`${theme}: bar, labels and hit areas are where they were`, Math.max(...moved) < 0.6 && Math.abs(m.bar.w - was.bar.w) < 0.6 && Math.abs(m.bar.h - was.bar.h) < 0.6 && m.bar.r === was.bar.r, `${Math.max(...moved).toFixed(2)} px`)
    }
    for (const [i, key] of [[0, 'albums'], [Math.floor(n / 2), 'middle'], [n - 1, 'last']]) {
      await win.evaluate((i) => {
        const link = [...document.querySelectorAll('a[href*="/library/"]')].find((a) => /Albums/.test(a.innerText) && a.parentElement.querySelectorAll('a').length >= 5)
        link.parentElement.querySelectorAll('a')[i].click()
      }, i)
      await sleep(1400)
      const now = await measure()
      const current = now.tabs.filter((t) => t.current === 'page')
      check(`${theme}: ${now.tabs[i].name}: one current tab`, current.length === 1 && current[0].name === now.tabs[i].name, current.map((t) => t.name).join(', '))
      if (process.env.SHOTS) {
        fs.mkdirSync(process.env.SHOTS, { recursive: true })
        await win.mouse.move(640, 700)
        await sleep(300)
        const c = { x: Math.max(0, now.bar.x - 8), y: Math.max(0, now.bar.y - 8), width: now.bar.w + 16, height: now.bar.h + 16 }
        await win.screenshot({ path: path.join(process.env.SHOTS, `tabs-${theme}-${key}-${SCALE * 100}.png`), clip: c })
      }
    }
    // Keyboard: every tab in turn, with a ring.
    const ring = await win.evaluate(async () => {
      const link = [...document.querySelectorAll('a[href*="/library/"]')].find((a) => /Albums/.test(a.innerText) && a.parentElement.querySelectorAll('a').length >= 5)
      const out = []
      for (const a of link.parentElement.querySelectorAll('a')) {
        a.focus({ focusVisible: true })
        await new Promise((r) => setTimeout(r, 250))
        const st = getComputedStyle(a)
        out.push(document.activeElement === a && (st.boxShadow !== 'none' || (st.outlineStyle !== 'none' && Number.parseFloat(st.outlineWidth) > 0)))
      }
      return out
    })
    check(`${theme}: every tab takes the keyboard and shows it`, ring.every(Boolean), ring.join(','))
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(saved))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
