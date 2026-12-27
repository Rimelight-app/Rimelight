// Does memory grow the longer the app is used? With nothing attached to the
// window (perf/plain.mjs; perf/soak.mjs keeps every answer of the server and
// grows by itself). Each round: Albums from top to bottom, 40 other albums, 10
// artists, Songs, a playlist of 10 000, the panel ten times, fullscreen three
// times, both themes, songs skipped. Then Home, 6 s of rest and one look.
//
// Usage: BUILDS="0.7.5=<folder> new=<folder>" ROUNDS=8 perf/xrun.sh node perf/long-use.mjs
// Profiles are those of perf/memory.mjs (signed in there or here).
import fs from 'node:fs'
import path from 'node:path'
import { api, findPlaylist, HEIGHT, launch, RIG, sleep, TILED, WIDTH } from './lib.mjs'
import { memory, plain } from './plain.mjs'
import { FULLSCREEN } from '../lib/open-fullscreen.mjs'

const BUILDS = (process.env.BUILDS ?? '').split(/\s+/).filter(Boolean).map((b) => b.split('='))
const ROUNDS = Number(process.env.ROUNDS ?? 8)
const list = (await findPlaylist('Big Playlist 10000')).id
const songs = (await api('search3', { query: 'Perf Song', songCount: 5 })).searchResult3.song

for (const [name, dir] of BUILDS) {
  const userData = path.join(RIG, `userdata-memory-${name}`)
  if (!fs.existsSync(path.join(userData, 'signed-in'))) {
    process.env.ELECTRON_BIN = path.join(dir, 'node_modules/electron/dist/electron')
    const s = await launch({ appDir: dir, userData, fresh: true })
    await sleep(3000)
    await s.close()
    fs.writeFileSync(path.join(userData, 'signed-in'), '')
  }
  const s = await plain(dir, userData)
  await s.main(`const w = BrowserWindow.fromWebContents(page); if (!w.isVisible()) w.show(); ${TILED ? '' : `w.setSize(${WIDTH}, ${HEIGHT})`}`)
  await s.page(`window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(${JSON.stringify(songs)}, 0); a.setPlayingState(true)`)
  await sleep(6000)
  const seen = [await memory(s)]
  for (let round = 0; round < ROUNDS; round++) {
    const albums = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 40, offset: 200 + round * 400 })).albumList2.album
    const artists = [...new Set(albums.map((a) => a.artistId))].slice(0, 10)
    await s.page(`const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      const go = async (hash, ms) => { location.hash = hash; await wait(ms) }
      const press = (id) => document.querySelector('[data-testid=' + id + ']')?.click()
      const wheel = async (px) => {
        const v = document.querySelector('#main-scroll-area #scroll-viewport')
        for (let i = 0; i < px / 600; i++) { v.scrollTop += 600; await wait(30) }
      }
      await go('/library/albums', 1500); await wheel(60000)
      for (const id of ${JSON.stringify(albums.map((a) => a.id))}) await go('/library/albums/' + id, 400)
      for (const id of ${JSON.stringify(artists)}) await go('/library/artists/' + id, 500)
      await go('/library/songs', 1000); await wheel(20000)
      await go('/library/playlists/${list}', 2500); await wheel(20000)
      for (let i = 0; i < 10; i++) { press(i % 2 ? 'player-lyrics-button' : 'player-queue-button'); await wait(500) }
      for (let i = 0; i < 3; i++) {
        document.querySelector('${FULLSCREEN}').click(); await wait(1500)
        window.__cp.player.getState().fullscreen.setIsFullscreen(false); await wait(700)
        press('player-button-next'); await wait(300)
      }
      window.__cp.player.getState().actions.closeDrawer?.()
      window.__cp.player.getState().actions.setSongList(${JSON.stringify(songs)}, 0)
      window.__cp.theme.getState().setTheme('${round % 2 ? 'glass' : 'liquid-glass'}')
      await go('/', 6000)`)
    seen.push(await memory(s))
  }
  const line = (k) => seen.map((m) => m[k] ?? 0).join(' ')
  console.log(`${name}: all ${line('all')}\n   window ${line('Tab')}\n   main ${line('Browser')}\n   graphics ${line('GPU')}`)
  await s.close()
}
process.exit(0)
