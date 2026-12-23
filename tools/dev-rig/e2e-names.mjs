// Every control has a name (0.8.0). Asks Chromium itself, through the tree it
// gives to screen readers, on every page, in the panels, the fullscreen
// player, the menus and Settings, in both themes. What had no name in 0.7.5
// (finding M7) is listed in KNOWN: nothing may be added to it, and part G
// empties it.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-names.mjs
//   LIST=1 prints every control without a name; WRITE=1 writes names-known.json
//   anew (only to make it shorter).
import fs from 'node:fs'
import path from 'node:path'
import { api, findAlbum, findPlaylist, launch, RIG, sleep } from './perf/lib.mjs'

/** "where|role" → how many are allowed to have no name. */
const FILE = new URL('./names-known.json', import.meta.url)
const KNOWN = JSON.parse(fs.readFileSync(FILE, 'utf8'))
const found = {}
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
const unnamed = async () => {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  const out = []
  for (const n of nodes) {
    if (n.ignored || !ROLES.has(n.role?.value) || n.name?.value?.trim()) continue
    let html = ''
    try {
      html = (await cdp.send('DOM.getOuterHTML', { backendNodeId: n.backendDOMNodeId })).outerHTML
    } catch {}
    out.push({ role: n.role.value, html: html.slice(0, 160) })
  }
  return { controls: nodes.filter((n) => !n.ignored && ROLES.has(n.role?.value)).length, out }
}
const go = async (hash, ms = 2200) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const look = async (where) => {
  const { controls, out } = await unnamed()
  const by = {}
  for (const o of out) by[o.role] = (by[o.role] ?? 0) + 1
  for (const [role, n] of Object.entries(by)) found[`${where}|${role}`] = n
  if (process.env.LIST) for (const o of out) console.log(`   ${where}: ${o.role} ${o.html}`)
  const more = Object.entries(by).filter(([role, n]) => n > (KNOWN[`${where}|${role}`] ?? 0))
  check(`${where}: every control has a name`, controls > 3 && !more.length, more.length ? `${more.map(([r, n]) => `${n} ${r} (known: ${KNOWN[`${where}|${r}`] ?? 0})`).join(', ')}: ${out.find((o) => o.role === more[0][0]).html}` : `${controls} controls${out.length ? `, ${out.length} known without` : ''}`)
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
  for (const theme of ['glass', 'liquid-glass']) {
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
    await win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
    await sleep(1800)
    await look(`${tag}fullscreen`)
    await win.keyboard.press('Escape')
    await sleep(1200)
  }
  for (const page of ['servers', 'appearance', 'audio', 'content', 'desktop', 'privacy', 'about']) {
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
  await win.keyboard.press('Escape')
  await sleep(300)
  await win.keyboard.press('Control+k')
  await sleep(900)
  await look('command menu')
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
if (process.env.WRITE) fs.writeFileSync(FILE, `${JSON.stringify(found, null, 1)}\n`)
process.exit(failed ? 1 : 0)
