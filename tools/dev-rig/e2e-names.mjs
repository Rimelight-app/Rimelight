// Every control has a name (0.8.0). Asks Chromium itself, through the tree it
// gives to screen readers, on every page, in the panels, the fullscreen
// player, the menus, the dialogs, Settings and the sign-in page, in both
// themes. 0.7.5 had about 70 controls without a name (finding M7); the list of
// them, names-known.json, is empty since 0.8.0 and stays empty.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-names.mjs
//   QUICK=1 leaves out the pages; LIST=1 prints every control without a name; LIST=all every control's name
import fs from 'node:fs'
import path from 'node:path'
import { api, findAlbum, findPlaylist, launch, RIG, sleep } from './perf/lib.mjs'
import { openMini, resizeMini } from './lib/mini.mjs'
import { openFullscreen } from './lib/open-fullscreen.mjs'

/** "where|role" → how many are allowed to have no name. */
const FILE = new URL('./names-known.json', import.meta.url)
const KNOWN = JSON.parse(fs.readFileSync(FILE, 'utf8'))
const ROLES = new Set(['button', 'link', 'slider', 'combobox', 'textbox', 'searchbox', 'checkbox', 'switch', 'radio', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'spinbutton', 'PopUpButton', 'dialog'])
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-names'), fresh: true })
const { win, cdp } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
await cdp.send('Accessibility.enable')
await cdp.send('DOM.enable')
const unnamed = async (cdp) => {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  const out = []
  const names = []
  for (const n of nodes) {
    if (n.ignored || !ROLES.has(n.role?.value)) continue
    if (n.name?.value?.trim()) {
      names.push(`${n.role.value} "${n.name.value.trim()}"`)
      continue
    }
    let html = ''
    try {
      html = (await cdp.send('DOM.getOuterHTML', { backendNodeId: n.backendDOMNodeId })).outerHTML
    } catch {}
    out.push({ role: n.role.value, html: html.slice(0, 400) })
  }
  return { names, controls: nodes.filter((n) => !n.ignored && ROLES.has(n.role?.value)).length, out }
}
const go = async (hash, ms = 2200) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const look = async (where, least = 4, from = cdp) => {
  const { controls, out, names } = await unnamed(from)
  if (process.env.LIST === 'all') console.log(`   ${where}: ${names.join(', ')}`)
  return { ...(await judge(where, controls, out, least)), where, names }
}
/** These names are there (the start of each is enough). */
const has = ({ where, names }, ...wanted) => {
  const missing = wanted.filter((w) => !names.some((n) => n.startsWith(w)))
  check(`${where}: ${wanted.length > 1 ? 'names' : 'name'} as shown beside it`, !missing.length, missing.length ? `missing ${missing.join(', ')} in ${names.join(', ').slice(0, 600)}` : wanted.join(', '))
}
const pressEscape = async () => {
  await win.keyboard.press('Escape')
  await sleep(500)
}
const judge = async (where, controls, out, least) => {
  const by = {}
  for (const o of out) by[o.role] = (by[o.role] ?? 0) + 1
  if (process.env.LIST) for (const o of out) console.log(`   ${where}: ${o.role} ${o.html}`)
  const more = Object.entries(by).filter(([role, n]) => n > (KNOWN[`${where}|${role}`] ?? 0))
  check(`${where}: every control has a name`, controls >= least && !more.length, more.length ? `${more.map(([r, n]) => `${n} ${r} (known: ${KNOWN[`${where}|${r}`] ?? 0})`).join(', ')}: ${out.find((o) => o.role === more[0][0]).html}` : `${controls} controls${out.length ? `, ${out.length} known without` : ''}`)
  return { controls }
}
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  const album = await findAlbum('Fault Test')
  const artist = album.artistId
  const p300 = await findPlaylist('Playlist 300')
  const songs = (await api('getAlbum', { id: album.id })).album.song
  await win.evaluate((list) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
  }, songs)
  for (const theme of process.env.QUICK ? [] : ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    const tag = theme === 'glass' ? '' : 'Liquid Glass, '
    for (const [name, hash] of [
      ['Home', '/'],
      ['Search', '/search'],
      ['Albums', '/library/albums'],
      ['Artists', '/library/artists'],
      ['Songs', '/library/songs'],
      ['Playlists', '/library/playlists'],
      ['Favorites', '/library/favorites'],
      ['Genres', '/library/genres'],
      ['album', `/library/albums/${album.id}`],
      ['artist', `/library/artists/${artist}`],
      ['playlist', `/library/playlists/${p300.id}`],
      ['Statistics', '/stats'],
      ['Now playing', '/now-playing'],
    ]) {
      await go(hash)
      await look(tag + name)
    }
    await win.evaluate(() => window.__cp.player.getState().actions.toggleQueueAction())
    await sleep(1200)
    await look(`${tag}Queue panel`)
    await win.evaluate(() => window.__cp.player.getState().actions.toggleLyricsAction())
    await sleep(1200)
    await look(`${tag}Lyrics panel`)
    await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
    await sleep(700)
    await openFullscreen(win)
    await sleep(1800)
    await look(`${tag}fullscreen`)
    await win.keyboard.press('Escape')
    await sleep(1200)
  }
  for (const page of ['servers', 'appearance', 'audio', 'content', 'desktop', 'privacy', 'history', 'about']) {
    await win.evaluate((p) => {
      const st = window.__cp.app.getState().settings
      st.setCurrentPage(p)
      st.setOpenDialog(true)
    }, page)
    await sleep(1200)
    await look(`Settings, ${page}`)
  }
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(700)
  await go(`/library/albums/${album.id}`)
  await win.locator('[data-test-id="table-row"]').nth(1).click({ button: 'right' })
  await sleep(700)
  await look('song menu')
  // 0.8.0: everything else that opens
  await win.getByRole('menuitem', { name: /info/i }).first().click()
  await sleep(1200)
  await look('song info', 1)
  await pressEscape()
  await win.keyboard.press('Control+k')
  await sleep(900)
  await look('command menu')
  await pressEscape()
  await win.locator('[data-testid=player-volume-popover-button]').click()
  await sleep(600)
  has(await look('volume'), 'slider "Volume"')
  await pressEscape()
  await go('/library/playlists')
  await win.locator('#main-scroll-area button').filter({ has: win.locator('svg.lucide-plus') }).first().click()
  await sleep(900)
  has(await look('new playlist'), 'textbox "Name', 'textbox "Comment"', 'switch "Public"')
  await pressEscape()
  await go('/library/albums?filter=byGenre')
  await win.locator('#main-scroll-area button[role=combobox]').first().click()
  await sleep(700)
  await look('genre list')
  await pressEscape()
  await go(`/library/albums/${album.id}`)
  await win.getByRole('button', { name: 'Search in album' }).click()
  await sleep(400)
  await win.locator('[data-testid=table-search] input').fill('Fault')
  await sleep(400)
  has(await look('album, search'), 'textbox "Search"', 'button "Clear"')
  // Glass, a long album: the pinned title bar is there only when it is seen
  const theme = await win.evaluate(() => {
    const st = window.__cp.theme.getState()
    const was = st.theme
    st.setTheme('glass')
    return was
  })
  await go(`/library/albums/${(await findAlbum('Big Album')).id}`)
  // What a screen reader gets of the pinned Play button: nothing, or its name
  const pinned = async () => {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#main-scroll-area .sticky .glass-panel button' })
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })
    return nodes[0].ignored ? 'not there' : nodes[0].name?.value
  }
  const top = await pinned()
  await win.evaluate(() => {
    document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop = 2000
  })
  await sleep(700)
  const down = await pinned()
  await look('long album, scrolled')
  check('long album: the pinned Play button exists only while it is seen', top === 'not there' && down === 'Play', `at the top: ${top}, scrolled: ${down}`)
  await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
  // Without covers a card has nothing but its own name
  await win.route(/\/rest\/getCoverArt/, (route) => route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }))
  await win.reload()
  await win.waitForFunction(() => window.__cp && document.querySelector('[data-testid=player-queue-button]'), null, { timeout: 20000 })
  await sleep(1500)
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  for (const [name, hash] of [
    ['Home', '/'],
    ['Albums', '/library/albums'],
    ['artist', `/library/artists/${artist}`],
  ]) {
    await go(hash)
    await look(`${name} without covers`)
  }
  await win.unroute(/\/rest\/getCoverArt/)
  // Settings with everything that a switch opens
  const settings = (page) =>
    win.evaluate((p) => {
      const st = window.__cp.app.getState().settings
      st.setCurrentPage(p)
      st.setOpenDialog(true)
    }, page)
  const turnOn = async (names) => {
    for (const name of names) {
      const el = win.getByRole('switch', { name, exact: true })
      if ((await el.getAttribute('aria-checked')) !== 'true') await el.click()
      await sleep(400)
    }
  }
  await settings('audio')
  await sleep(1000)
  await turnOn(['ReplayGain'])
  has(await look('Settings, audio, ReplayGain on'), 'combobox "Audio engine"', 'button "PreAmp (dB) Lower"', 'textbox "PreAmp (dB)"')
  await settings('privacy')
  await sleep(1000)
  await turnOn(['Animated covers', 'Use a custom URL'])
  await look('Settings, privacy, own addresses')
  await settings('servers')
  await sleep(1000)
  await win.getByRole('button', { name: /Add server/ }).click()
  await sleep(500)
  has(await look('Settings, a new server'), 'textbox "Server address"')
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(700)
  // One main area on every page (0.7.5 had two)
  for (const hash of ['/', '/library/albums', '/stats', '/now-playing']) {
    await go(hash, 1200)
    const n = await win.evaluate(() => document.querySelectorAll('main, [role=main]').length)
    check(`${hash}: one main area`, n === 1, String(n))
  }
  // The mini player (0.8.1), in each of its layouts
  if (await win.evaluate(() => Boolean(window.api.mini))) {
    await win.evaluate((list) => window.__cp.player.getState().actions.setSongList(list, 1), songs)
    await sleep(800)
    const mini = await openMini(s)
    const own = await mini.context().newCDPSession(mini)
    await own.send('Accessibility.enable')
    await own.send('DOM.enable')
    for (const [name, w, h, least] of [['Strip', 340, 72, 6], ['Card', 340, 124, 7], ['large Card', 480, 220, 8], ['Cover', 260, 260, 7], ['Tall', 290, 600, 9]]) {
      await resizeMini(s, w, h)
      await sleep(500)
      const seen = await look(`mini player, ${name}`, least, own)
      has(seen, 'button "Back to Rimelight"', 'button "Keep on top"', 'button "Pause"', 'button "Next"', 'slider "Playback position"')
      if (name === 'Tall') has(seen, 'button "Enable shuffle"', 'button "Like ', 'button "Play ')
    }
    const n = await mini.evaluate(() => [document.querySelectorAll('main').length, document.title])
    check('mini player: one main area and a title', n[0] === 1 && n[1] === 'Rimelight Mini Player', n.join(', '))
    await win.evaluate(() => window.api.mini.toggle())
    await sleep(800)
  }
  // Signed out
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await sleep(600)
  await win.getByRole('menuitem', { name: /log ?out/i }).first().click()
  await sleep(800)
  await win.getByRole('button', { name: /^Log out$/ }).last().click()
  await win.locator('#username').waitFor({ timeout: 15_000 })
  await sleep(800)
  has(await look('sign-in'), 'textbox "URL', 'textbox "Username', 'textbox "Password')
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
