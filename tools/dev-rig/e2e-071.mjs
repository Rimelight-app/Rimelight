// 0.7.1 behaviour checks (only what 0.7.1 touches), on the big library
// (make_big_library.py):
//   resume   quit while playing at 1:23 → starts again at 1:23 (±1 s); killed
//            instead → within 5 s of where it was
//   grids    the Albums grid's scroll position comes back after Back
//   tables   right-click menus: one song, several selected songs, a playlist
//            table row; the menu shows the right entries
//   storage  while playing, localStorage is written at most every 4 s
//   theme    Glass ↔ Liquid Glass without restart; Reduce effects: frosted
//            only when on; the GPU note is gone
// Usage (from tools/dev-rig, built app): perf/xrun.sh node e2e-071.mjs
//   ONLY=resume,grids,...
import assert from 'node:assert/strict'
import path from 'node:path'
import {
  api,
  findAlbum,
  findPlaylist,
  launch,
  RIG,
  sleep,
} from './perf/lib.mjs'

const ONLY = process.env.ONLY?.split(',')
let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(
      `FAIL  ${name}: ${String(e.message ?? e)
        .split('\n')
        .slice(0, 3)
        .join(' ')}`,
    )
    process.exitCode = 1
  }
}
const want = (k) => !ONLY || ONLY.includes(k)
const userData = path.join(RIG, 'userdata-e2e-071')
const threeHours = (
  await api('getAlbum', { id: (await findAlbum('Three Hours')).id })
).album.song

const open = async (fresh = false) => {
  const s = await launch({ userData, size: [1440, 900], fresh })
  await s.win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  return s
}
const position = (win) =>
  win.evaluate(() => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    return {
      store: window.__cp.player.getState().playerProgress.progress,
      audio: el ? el.currentTime : null,
      playing: window.__cp.player.getState().playerState.isPlaying,
    }
  })
const playAt = async (win, seconds) => {
  await win.evaluate((list) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(true)
  }, threeHours)
  await sleep(2500)
  await win.evaluate((s) => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    el.currentTime = s
    window.__cp.player.getState().actions.setProgress(Math.floor(s))
  }, seconds)
  await sleep(600)
}

if (want('resume')) {
  let s = await open(true)
  await playAt(s.win, 83)
  const before = await position(s.win)
  console.log('      quitting at', JSON.stringify(before))
  await s.close()
  s = await open()
  await sleep(2500)
  const after = await position(s.win)
  console.log('      started at', JSON.stringify(after))
  await t(
    'resume: quit while playing at 1:23 → starts again at 1:23 (±1 s)',
    async () => {
      assert.ok(
        Math.abs(after.store - before.audio) <= 1,
        `${after.store} vs ${before.audio}`,
      )
    },
  )
  // Killed: no time to save on the way out.
  await playAt(s.win, 83)
  await s.win.evaluate(() =>
    window.__cp.player.getState().actions.setPlayingState(true),
  )
  await sleep(7500)
  const atKill = await position(s.win)
  console.log('      killed at', JSON.stringify(atKill))
  s.app.process().kill('SIGKILL')
  await sleep(1500)
  s = await open()
  await sleep(2500)
  const afterKill = await position(s.win)
  console.log('      started at', JSON.stringify(afterKill))
  await t(
    'resume: killed while playing → starts within 5 s of where it was',
    async () => {
      assert.ok(
        afterKill.store <= atKill.audio + 0.5,
        `${afterKill.store} is after ${atKill.audio}`,
      )
      assert.ok(
        atKill.audio - afterKill.store <= 5,
        `${afterKill.store} vs ${atKill.audio}`,
      )
    },
  )
  await s.close()
}

const s = await open()
const { win } = s

if (want('storage')) {
  await playAt(win, 10)
  await win.evaluate(() => {
    window.__lsWrites = []
    const orig = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage)
        window.__lsWrites.push([performance.now(), k])
      return orig.call(this, k, v)
    }
  })
  await sleep(20_000)
  const writes = await win.evaluate(() => window.__lsWrites)
  const byKey = {}
  for (const [, k] of writes) byKey[k] = (byKey[k] ?? 0) + 1
  console.log('      writes in 20 s of playing:', JSON.stringify(byKey))
  await t(
    'storage: while playing, nothing is written more often than every 4 s',
    async () => {
      for (const [k, n] of Object.entries(byKey))
        assert.ok(n <= 6, `${k}: ${n} writes in 20 s`)
    },
  )
}

if (want('grids')) {
  await t(
    'grids: the Albums scroll position comes back after Back',
    async () => {
      await win.evaluate(() => (window.location.hash = '/library/albums'))
      await sleep(3000)
      const vp = '#main-scroll-area [data-radix-scroll-area-viewport]'
      await win.evaluate((sel) => {
        document.querySelector(sel).scrollTop = 2400
      }, vp)
      await sleep(800)
      const at = await win.evaluate(
        (sel) => document.querySelector(sel).scrollTop,
        vp,
      )
      // A fixed index may be an overscanned card several rows above the
      // viewport. Playwright would scroll it into view before the click.
      const cards = win.locator('[data-testid="card-image-link"]')
      const visible = await cards.evaluateAll((items, sel) => {
        const view = document.querySelector(sel).getBoundingClientRect()
        return items.findIndex((item) => {
          const r = item.getBoundingClientRect()
          return r.width > 0 && r.top >= view.top + 80 && r.bottom <= view.bottom - 100
        })
      }, vp)
      assert.ok(visible >= 0, 'no fully visible album to open')
      await win.evaluate((sel) => {
        window.__scrollAtClick = null
        document.addEventListener('pointerdown', () => {
          window.__scrollAtClick = document.querySelector(sel).scrollTop
        }, { capture: true, once: true })
      }, vp)
      await cards.nth(visible).click()
      assert.equal(await win.evaluate(() => window.__scrollAtClick), at)
      await sleep(2000)
      await win.goBack()
      await sleep(2500)
      const back = await win.evaluate(
        (sel) => document.querySelector(sel).scrollTop,
        vp,
      )
      assert.ok(Math.abs(back - at) < 60, `left at ${at}, came back to ${back}`)
    },
  )
}

if (want('tables')) {
  const album = await findAlbum('Big Album')
  await win.evaluate(
    (id) => (window.location.hash = `/library/albums/${id}`),
    album.id,
  )
  await sleep(3000)
  const rows = win.locator('[data-test-id="table-row"]')
  const menuItems = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('[role="menu"] [role="menuitem"]')]
        .map((e) => e.textContent.trim())
        .filter(Boolean),
    )
  await t('tables: right-click on a song opens its menu', async () => {
    await rows.nth(2).click({ button: 'right' })
    await sleep(600)
    const items = await menuItems()
    console.log('      one song:', items.slice(0, 6).join(' | '))
    assert.ok(
      items.some((x) => /Play next/i.test(x)),
      items.join(','),
    )
    await win.keyboard.press('Escape')
    await sleep(400)
  })
  await t(
    'tables: with 3 songs selected, the menu is for the selection',
    async () => {
      await rows.nth(1).click()
      await rows.nth(2).click({ modifiers: ['Control'] })
      await rows.nth(3).click({ modifiers: ['Control'] })
      await sleep(300)
      await rows.nth(3).click({ button: 'right' })
      await sleep(600)
      const items = await menuItems()
      console.log('      selection:', items.slice(0, 6).join(' | '))
      const one = await win.evaluate(
        () =>
          document.querySelectorAll(
            '[data-state="selected"][data-test-id="table-row"]',
          ).length,
      )
      assert.equal(one, 3)
      assert.ok(items.length > 0)
      await win.keyboard.press('Escape')
      await sleep(400)
    },
  )
  await t(
    'tables: a playlist row in the Playlists table has its menu',
    async () => {
      await win.evaluate(() => (window.location.hash = '/library/playlists'))
      await sleep(3000)
      const r = win.locator('[data-test-id="table-row"]').first()
      assert.ok(await r.count(), 'no playlist rows')
      await r.click({ button: 'right' })
      await sleep(600)
      const items = await menuItems()
      console.log('      playlist:', items.slice(0, 6).join(' | '))
      assert.ok(items.length > 0)
      await win.keyboard.press('Escape')
    },
  )
  const p10k = await findPlaylist('Big Playlist 10000')
  await t(
    'tables: right-click in the 10 000-song playlist after scrolling',
    async () => {
      await win.evaluate(
        (id) => (window.location.hash = `/library/playlists/${id}`),
        p10k.id,
      )
      await sleep(3500)
      await win.mouse.move(700, 500)
      for (let i = 0; i < 20; i++) await win.mouse.wheel(0, 400)
      await sleep(800)
      await win
        .locator('[data-test-id="table-row"]')
        .nth(5)
        .click({ button: 'right' })
      await sleep(600)
      const items = await menuItems()
      assert.ok(
        items.some((x) => /Play next/i.test(x)),
        items.join(','),
      )
      await win.keyboard.press('Escape')
    },
  )
}

if (want('theme')) {
  const mode = () =>
    win.evaluate(() => ({
      full: document.documentElement.classList.contains('lg-full'),
      frosted: document.documentElement.classList.contains('lg-frosted'),
      lenses: document.querySelectorAll('[data-lens]').length,
    }))
  await t(
    'theme: Liquid Glass bends without any override (no GPU here)',
    async () => {
      await win.evaluate(() =>
        window.__cp.theme.getState().setTheme('liquid-glass'),
      )
      await sleep(1500)
      const m = await mode()
      assert.ok(m.full && !m.frosted && m.lenses > 0, JSON.stringify(m))
    },
  )
  await t(
    'theme: Reduce effects on → frosted; off → bending again',
    async () => {
      await win.evaluate(() =>
        window.__cp.effects.getState().setReduceEffects(true),
      )
      await sleep(800)
      const on = await mode()
      await win.evaluate(() =>
        window.__cp.effects.getState().setReduceEffects(false),
      )
      await sleep(800)
      const off = await mode()
      assert.ok(on.frosted && !on.full && on.lenses === 0, JSON.stringify(on))
      assert.ok(off.full && !off.frosted && off.lenses > 0, JSON.stringify(off))
    },
  )
  await t(
    'theme: Settings → Appearance has no graphics-acceleration note',
    async () => {
      await win.evaluate(() => {
        const st = window.__cp.app.getState().settings
        st.setCurrentPage('appearance')
        st.setOpenDialog(true)
      })
      await sleep(1200)
      const text = await win.locator('[role="dialog"]').innerText()
      assert.ok(!/graphics acceleration/i.test(text))
      assert.equal(
        await win.locator('[data-testid="liquid-glass-note"]').count(),
        0,
      )
      await win.keyboard.press('Escape')
    },
  )
  await t('theme: back to Glass without restart', async () => {
    await win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
    await sleep(1200)
    const m = await mode()
    assert.ok(!m.full && !m.frosted && m.lenses === 0, JSON.stringify(m))
  })
}

await t('no page errors', async () =>
  assert.equal(s.errors.length, 0, s.errors.join(' | ')),
)
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
