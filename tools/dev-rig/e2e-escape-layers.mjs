// One thing at a time (0.7.5): Escape and Back close or leave exactly one
// level, menus stay inside the window and give the keyboard back, and
// closing the panel in the middle of a queue drag changes nothing.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-escape-layers.mjs
import path from 'node:path'
import { api, findAlbum, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const s = await launch({ size: [1280, 800], userData: path.join(RIG, 'userdata-escape-layers'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const state = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const m = document.querySelector('[role=menu]')
    const r = m?.getBoundingClientRect()
    return {
      panel: p.playerState.mainDrawerState,
      full: p.fullscreen.isFullscreen,
      settings: window.__cp.app.getState().settings.openDialog,
      menu: Boolean(m),
      inside: r ? r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight : null,
      box: r ? [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') : null,
      hash: window.location.hash,
      queue: p.songlist.currentList.map((x) => x.title).join('|'),
      focus: document.activeElement?.dataset?.testid || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName,
      dragging: Boolean(document.querySelector('[data-dragging]')),
    }
  })
const esc = async () => {
  await win.keyboard.press('Escape')
  await sleep(700)
}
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
    await sleep(700)
    // A song row's menu near the bottom right corner, with the panel open.
    await win.evaluate(() => (window.location.hash = '/library/songs'))
    await sleep(2000)
    await win.evaluate(() => window.__cp.player.getState().actions.showPanel?.('queue'))
    await sleep(900)
    const row = await win.evaluate(() => {
      const all = [...document.querySelectorAll('main [data-row-index]')].map((a) => a.getBoundingClientRect()).filter((r) => r.top > 120 && r.bottom < innerHeight - 100)
      const r = all.at(-1)
      return { x: Math.min(r.right, innerWidth - 400) - 12, y: r.bottom - 8 }
    })
    await win.mouse.click(row.x, row.y, { button: 'right' })
    await sleep(500)
    let x = await state()
    check(`${theme}: a song's menu at the edge stays in the window`, x.menu && x.inside, x.box)
    await esc()
    x = await state()
    check(`${theme}: Escape closes the menu, not the panel`, !x.menu && x.panel && x.hash.includes('/library/songs'))
    await win.evaluate(() => (window.location.hash = '/library/albums'))
    await sleep(1500)
    // A menu opened from a button gives the keyboard back to it.
    await win.getByTestId('sleep-timer-button').focus()
    await win.keyboard.press('Enter')
    await sleep(500)
    x = await state()
    check(`${theme}: the sleep timer's menu opens from the keyboard, in the window`, x.menu && x.inside, x.box)
    await esc()
    x = await state()
    check(`${theme}: … and gives the keyboard back`, !x.menu && x.focus === 'sleep-timer-button' && x.panel, x.focus)
    // Settings over the panel.
    await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
    await sleep(900)
    await esc()
    x = await state()
    check(`${theme}: Escape closes Settings only`, !x.settings && x.panel)
    // Fullscreen over the panel, a level each.
    await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
    await sleep(1000)
    await esc()
    x = await state()
    check(`${theme}: Escape closes the fullscreen player only`, !x.full && x.panel)
    // The pointer still over a bar, its time bubble open (0.8.0: until then
    // Escape did nothing there).
    for (const bar of ['fullscreen-progress-slider', 'player-volume-slider']) {
      await win.locator('[data-testid=track-fullscreen-button]').click()
      await sleep(900)
      const at = await win.locator(`.cp-fullscreen-drawer [data-testid=${bar}]`).boundingBox()
      const [cx, cy] = [at.x + at.width / 2, at.y + at.height / 2]
      await win.mouse.move(cx - 30, cy)
      if (bar.includes('progress')) {
        // In the middle of a drag Escape is the drag's alone.
        const place = () => win.evaluate(() => window.__cp.player.getState().playerState.audioPlayerRef?.currentTime ?? 0)
        const was = await place()
        await win.mouse.down()
        await win.mouse.move(cx + 60, cy, { steps: 4 })
        await win.keyboard.press('Escape')
        await sleep(400)
        const after = await place()
        await win.mouse.up()
        await sleep(300)
        check(`${theme}: Escape in the middle of a drag along the song ends only that`, (await state()).full && Math.abs(after - was) < 2 && Math.abs((await place()) - was) < 3, `${was} → ${await place()} s`)
      }
      await win.mouse.click(cx, cy)
      await sleep(500)
      const bubble = await win.evaluate(() => document.querySelectorAll('[role=tooltip]').length)
      await win.keyboard.press('Escape')
      await sleep(900)
      x = await state()
      check(`${theme}: ${bar}: Escape closes the player with the pointer still over the bar`, bubble > 0 && !x.full && x.panel, `${bubble} bubbles, open: ${x.full}`)
    }
    // Closing the panel in the middle of a drag.
    const before = x.queue
    const from = await win.locator('aside [data-row-index="1"]').boundingBox()
    await win.mouse.move(from.x + 120, from.y + 30)
    await win.mouse.down()
    for (let i = 1; i <= 8; i++) {
      await win.mouse.move(from.x + 120, from.y + 30 + i * 18)
      await sleep(16)
    }
    const mid = await state()
    await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
    await sleep(600)
    await win.mouse.up()
    await sleep(400)
    x = await state()
    check(`${theme}: the panel closed in the middle of a drag: nothing moved, nothing stuck`, mid.dragging && x.queue === before && !x.dragging && !x.panel, `dragging ${mid.dragging}`)
    await win.evaluate(() => window.__cp.player.getState().actions.showPanel?.('queue'))
    await sleep(900)
    x = await state()
    check(`${theme}: … also when it opens again`, x.queue === before && !x.dragging)
    await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
    await sleep(500)
    // Back: one page each time, in the order they were opened.
    const album = await findAlbum('Fault Test')
    await win.evaluate((h) => (window.location.hash = h), `/library/albums/${album.id}`)
    await sleep(1500)
    await win.evaluate(() => (window.location.hash = '/search'))
    await sleep(900)
    await win.evaluate(() => history.back())
    await sleep(900)
    const one = (await state()).hash
    await win.evaluate(() => history.back())
    await sleep(900)
    const two = (await state()).hash
    check(`${theme}: Back twice: the album, then Albums`, one.includes(album.id) && /library\/albums(\?|$)/.test(two), `${one} ${two}`)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
