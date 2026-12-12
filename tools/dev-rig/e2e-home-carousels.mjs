// Home carousels while the right-hand panel slides (0.6.8): they re-measure
// once when the resizing stops instead of on every frame, and must look the
// same as before: the header slide and a scrolled row stay exactly in place
// on every sampled frame, autoplay keeps going, and nothing re-measures while
// Home sits still.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-home-carousels.mjs [shots dir]
import fs from 'node:fs'
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const shots = process.argv[2] || path.join(RIG, 'shots', 'home-carousels')
fs.mkdirSync(shots, { recursive: true })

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

const s = await launch({ userData: path.join(RIG, 'userdata-home-carousels') })
const { win, cdp } = s
await sleep(1500)
// Something in the queue, so the panel buttons work.
const songs = await win.evaluate(async () => {
  const r = await fetch(
    `${window.__cp.app.getState().data.url}/rest/getRandomSongs?u=admin&p=test1234&v=1.16.1&c=e2e&f=json&size=8`,
  )
  return (await r.json())['subsonic-response'].randomSongs.song
})
await win.evaluate((list) => window.__cp.player.getState().actions.setSongList(list, 0), songs)
await sleep(500)
await win.evaluate(() => {
  window.__cp.player.getState().actions.setPlayingState(false)
  window.__cp.effects.getState().setReduceEffects(false)
  window.__cp.app.getState().pages.setHomeAutoScrollEnabled(true)
  window.location.hash = '/'
})
await sleep(3500)

const panelOpen = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState().playerState
    return p.mainDrawerState && (p.lyricsState || p.queueState)
  })
if (await panelOpen()) {
  await win.locator('[data-testid=player-queue-button]').click()
  await sleep(900)
}

// Header past its first slide, one row scrolled once.
for (let k = 0; k < 2; k++) {
  await win.locator('[data-testid=header-carousel-next]').click()
  await sleep(900)
}
await win.locator('[data-testid=preview-list-next-button]:not([disabled])').first().click()
await sleep(1200)
await win.evaluate(() => {
  const b = [...document.querySelectorAll('[data-testid=preview-list-prev-button]')].find((x) => !x.disabled)
  let el = b
  while (el && !el.querySelector('[data-testid=preview-list-carousel]')) el = el.parentElement
  el.querySelector('[data-testid=preview-list-carousel]').setAttribute('data-probe', '1')
})

// How far the visible slide is from where it belongs, in px.
const sample = () =>
  win.evaluate(() => {
    const hv = document.querySelector('[data-testid=header-carousel] > div')
    const hb = hv.getBoundingClientRect()
    const hs = [...document.querySelectorAll('[data-testid^=carousel-header-song-]')].map((e) => e.getBoundingClientRect())
    const pv = document.querySelector('[data-probe] > div')
    const pb = pv.getBoundingClientRect()
    const ps = [...pv.querySelectorAll('[data-testid^=preview-list-carousel-item-]')].map((e) => e.getBoundingClientRect())
    return {
      header: Math.min(...hs.map((r) => Math.abs(r.left - hb.left))),
      row: Math.min(...ps.map((r) => Math.abs(r.left + 16 - pb.left))),
      // Which slide the track shows (its offset in slide widths).
      slide: Math.round(
        -new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-testid^=carousel-header-song-]').parentElement).transform).m41 / hb.width,
      ),
    }
  })
const slideIndex = (x) => x.slide

// Autoplay turns every 10 s and arrow clicks don't restart its timer: wait
// for a turn, so the panel opens and closes well before the next one (a turn
// already running when the panel moves is re-measured at once, as before).
{
  const first = (await sample()).slide
  for (let i = 0; i < 60 && (await sample()).slide === first; i++) await sleep(250)
  await sleep(1200)
  if ((await sample()).slide === 0) {
    await win.locator('[data-testid=header-carousel-next]').click()
    await sleep(900)
  }
}
const start = await sample()
for (const phase of ['opens', 'closes']) {
  await t(`panel ${phase}: header slide and scrolled row stay in place on every frame`, async () => {
    const before = await sample()
    await win.locator('[data-testid=player-queue-button]').click()
    const xs = []
    for (let i = 0; i < 14; i++) {
      xs.push(await sample())
      if (i === 3) await win.screenshot({ path: path.join(shots, `panel-${phase}-mid.png`) })
      await sleep(25)
    }
    await sleep(600)
    const after = await sample()
    await win.screenshot({ path: path.join(shots, `panel-${phase}-end.png`) })
    const worstHeader = Math.max(...xs.map((x) => x.header), after.header)
    const worstRow = Math.max(...xs.map((x) => x.row), after.row)
    if (worstHeader > 1.5) console.log("frames", JSON.stringify([before, ...xs, after].map((x) => [Math.round(x.header), x.slide])))
    assert(worstHeader <= 1.5, `header off by ${worstHeader.toFixed(1)} px`)
    assert(worstRow <= 1.5, `row off by ${worstRow.toFixed(1)} px`)
    assert(slideIndex(after) === slideIndex(before), `header moved from slide ${slideIndex(before) + 1} to ${slideIndex(after) + 1}`)
  })
}

await t('the header is still on the slide it was on before the panel opened', async () => {
  const now = await sample()
  assert(slideIndex(start) > 0, 'the header was on its first slide')
  assert(slideIndex(now) === slideIndex(start), `slide ${slideIndex(now) + 1} (started on ${slideIndex(start) + 1})`)
})

await t('autoplay still turns the header afterwards', async () => {
  const a = await sample()
  await sleep(11500)
  const b = await sample()
  assert(slideIndex(b) !== slideIndex(a), `still on slide ${slideIndex(b) + 1}`)
})

await t('Home sitting still: the carousels don\'t keep re-measuring', async () => {
  await sleep(1500)
  await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReturnAsStream' })
  await sleep(3000)
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  const { stream } = await done
  let data = ''
  for (;;) {
    const c = await cdp.send('IO.read', { handle: stream })
    data += c.data
    if (c.eof) break
  }
  const ev = JSON.parse(data).traceEvents ?? JSON.parse(data)
  const calls = ev.filter((e) => e.ph === 'X' && e.name === 'FunctionCall' && /embla|preview-list/.test(e.args?.data?.url || ''))
  const ms = calls.reduce((a, e) => a + e.dur / 1000, 0)
  assert(ms < 30, `${calls.length} carousel calls, ${ms.toFixed(1)} ms in 3 s`)
})

await t('no page errors', async () => assert(s.errors.length === 0, s.errors.join(' | ')))
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
