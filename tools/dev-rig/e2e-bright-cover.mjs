// Bright covers are darkened behind the page (0.8.0; nothing checked this
// promise of 0.7.5). A white cover plays; everything but the background is
// hidden and the picture itself is measured: white text needs 4.5:1, which is
// a background no brighter than about 119 of 255 (relative luminance 0.183).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-bright-cover.mjs
import path from 'node:path'
import { PNG } from 'pngjs'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const white = (() => {
  const p = new PNG({ width: 300, height: 300 })
  p.data.fill(255)
  return PNG.sync.write(p)
})()
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-bright'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
await win.route(/\/rest\/getCoverArt/, (route) =>
  route.fulfill({ status: 200, contentType: 'image/png', body: white, headers: { 'access-control-allow-origin': '*' } }),
)
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** White text's contrast on the brightest quarter of the picture. */
const contrast = async () => {
  const p = PNG.sync.read(await win.screenshot())
  const l = []
  for (let i = 0; i < p.data.length; i += 4 * 37) l.push(0.2126 * lin(p.data[i]) + 0.7152 * lin(p.data[i + 1]) + 0.0722 * lin(p.data[i + 2]))
  l.sort((a, b) => a - b)
  return Math.round((1.05 / (l[Math.floor(l.length * 0.75)] + 0.05)) * 100) / 100
}
/** Hides all text, pictures and controls; backgrounds stay. */
const bare = (on) =>
  win.evaluate((v) => {
    document.getElementById('bare')?.remove()
    if (!v) return
    const st = document.createElement('style')
    st.id = 'bare'
    st.textContent = '#main-scroll-area, header, nav, aside, .cp-player-bar, .cp-fullscreen-drawer img, .cp-fullscreen-drawer button, .cp-fullscreen-drawer p, .cp-fullscreen-drawer span, .cp-fullscreen-drawer h2 { visibility: hidden !important }'
    document.head.append(st)
  }, on)
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  const songs = (await api('search3', { query: 'Fault', songCount: 5 })).searchResult3.song
  await win.evaluate((list) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
    window.location.hash = '/library/albums'
  }, songs)
  await sleep(3500)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await win.evaluate(() => window.__cp.settings.getState().set({ backdrop: 'normal' }))
    await sleep(1800)
    await bare(true)
    await sleep(200)
    const normal = await contrast()
    check(`${theme}: white text on a white cover, background Normal`, normal >= 4.5, `${normal}:1`)
    await win.evaluate(() => window.__cp.settings.getState().set({ backdrop: 'vivid' }))
    await sleep(1500)
    const vivid = await contrast()
    // Vivid is left as bright as the cover: proof that the cover is measured.
    check(`${theme}: background Vivid stays bright`, vivid < normal - 0.5, `${vivid}:1`)
    await win.evaluate(() => window.__cp.settings.getState().set({ backdrop: 'normal' }))
    await bare(false)
  }
  await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
  await sleep(2500)
  await bare(true)
  await sleep(300)
  const full = await contrast()
  check('fullscreen: white text on a white cover', full >= 4.5, `${full}:1`)
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
