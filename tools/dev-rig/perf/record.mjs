// Records the window while something moves (0.7.5): a short film for the eye,
// and its frames as pictures to go through one by one. Under Xvfb the speed
// says nothing about a real computer; what is on each picture does.
// Usage (from tools/dev-rig): perf/xrun.sh node perf/record.mjs <out dir>
//   THEME=glass|liquid-glass WHAT=panel,cover,turn,seek,undo,tabs,lyrics
//   SIZE2=1280x800 FPS=60
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep } from './lib.mjs'
import { openFullscreen } from '../lib/open-fullscreen.mjs'

const out = process.argv[2] || path.join(RIG, 'film')
fs.mkdirSync(out, { recursive: true })
const THEME = process.env.THEME || 'liquid-glass'
const WHAT = (process.env.WHAT || 'panel,cover,turn,seek,undo').split(',')
const [W, H] = (process.env.SIZE2 || '1280x800').split('x').map(Number)
const FPS = Number(process.env.FPS || 60)
const s = await launch({ size: [W, H], userData: path.join(RIG, `userdata-record-${THEME}`), fresh: true })
const { app, win } = s
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
await win.evaluate(({ list, theme }) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
  window.__cp.theme.getState().setTheme(theme)
  window.location.hash = '/library/albums'
}, { list: songs, theme: THEME })
await sleep(4500)
const b = await app.evaluate(({ BrowserWindow, webContents }) => webContents.getAllWebContents().map((c) => BrowserWindow.fromWebContents(c)).find(Boolean).getContentBounds())
const click = (id) => win.evaluate((x) => document.querySelector(`[data-testid=${x}]`).click(), id)
async function film(name, act) {
  const file = path.join(out, `${THEME}-${name}.mp4`)
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-framerate', String(FPS), '-video_size', `${b.width}x${b.height}`, '-i', `${process.env.DISPLAY}+${b.x},${b.y}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] })
  await sleep(900)
  await act()
  await sleep(500)
  ff.stdin.write('q')
  await new Promise((r) => ff.once('exit', r))
  // One picture per frame that differs from the one before.
  const dir = path.join(out, `${THEME}-${name}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir)
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', 'mpdecimate=hi=200:lo=100:frac=0.0005,showinfo', '-fps_mode', 'passthrough', '-frame_pts', '1', path.join(dir, '%06d.jpg')], { stdio: 'ignore' })
  console.log(`${file}: ${fs.readdirSync(dir).length} different pictures`)
}
const acts = {
  panel: async () => {
    await click('player-queue-button')
    await sleep(1100)
    await click('player-queue-button')
    await sleep(900)
  },
  lyrics: async () => {
    await click('player-lyrics-button')
    await sleep(1200)
    await click('player-lyrics-button')
    await sleep(900)
  },
  cover: async () => {
    await openFullscreen(win)
    await sleep(1300)
    await win.keyboard.press('Escape')
    await sleep(1100)
  },
  turn: async () => {
    await openFullscreen(win)
    await sleep(260)
    await win.keyboard.press('Escape')
    await sleep(1100)
  },
  tabs: async () => {
    for (const h of ['artists', 'songs', 'genres', 'albums']) {
      await win.evaluate((x) => (window.location.hash = `/library/${x}`), h)
      await sleep(900)
    }
  },
  seek: async () => {
    const r = await win.getByTestId('player-progress-slider').boundingBox().catch(() => null) ?? await win.locator('.cp-player-bar [role=slider]').first().locator('xpath=ancestor::*[contains(@class,"cp-progress")][1]').boundingBox()
    const y = r.y + r.height / 2
    await win.mouse.move(r.x + r.width * 0.2, y)
    await win.mouse.down()
    for (let i = 0; i <= 12; i++) {
      await win.mouse.move(r.x + r.width * (0.2 + i * 0.05), y)
      await sleep(50)
    }
    await win.mouse.up()
    await sleep(600)
  },
  undo: async () => {
    await click('player-queue-button')
    await sleep(1000)
    await win.locator('aside [data-row-index="1"]').first().hover()
    await sleep(400)
    await win.locator('aside [data-row-index="1"] [data-testid=queue-remove]').first().click()
    await sleep(900)
    await win.getByTestId('undo-remove').click()
    await sleep(700)
    await click('player-queue-button')
    await sleep(700)
  },
}
for (const w of WHAT) await film(w, acts[w])
await s.close()
