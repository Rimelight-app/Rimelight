// 0.7.4 follow-up: settled screenshots for pixel comparison between builds.
// Albums, Big Album, Home and the 10 000-song playlist, both themes, panel
// closed and open (Queue), with a fixed queue and no playback. Saves PNGs to
// SHOTS=<dir>; compare two builds with perf/pixel-diff.mjs.
// Usage (from tools/dev-rig): SHOTS=<dir> RIMELIGHT_APP=<app> perf/xrun.sh node perf/panel-shots.mjs
import fs from 'node:fs'
import path from 'node:path'
import { api, findAlbum, findPlaylist, go, launch, RIG, sleep } from './lib.mjs'

const out = process.env.SHOTS
fs.mkdirSync(out, { recursive: true })
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const big = await findAlbum('Big Album')
const p10k = await findPlaylist('Big Playlist 10000')
const pages = { albums: '/library/albums', album: `/library/albums/${big.id}`, home: '/', playlist: `/library/playlists/${p10k.id}` }
const s = await launch({ userData: path.join(RIG, 'userdata-panel-shots'), fresh: true, size: [1600, 900] })
const { win } = s
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await win.mouse.move(2, 450)
for (const theme of ['glass', 'liquid-glass']) {
  await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
  for (const [name, hash] of Object.entries(pages)) {
    await go(win, '/library/songs', 800)
    await go(win, hash, 4000)
    await win.screenshot({ path: path.join(out, `${theme}-${name}-closed.png`) })
    await win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').click())
    await sleep(2200)
    await win.screenshot({ path: path.join(out, `${theme}-${name}-open.png`) })
    await win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').click())
    await sleep(1500)
    await win.screenshot({ path: path.join(out, `${theme}-${name}-reclosed.png`) })
  }
}
console.log('errors', s.errors.length)
await s.close()
