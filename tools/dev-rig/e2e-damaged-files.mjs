// Files of the profile that lost their content, as after a power cut: empty,
// cut in half, or noise. The app starts all the same, signed in, with the
// queue, and the damaged file is made anew. Until 0.7.5 one damaged file in
// "store" (the window's place, for example) kept the app from starting at all.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-damaged-files.mjs
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const good = path.join(RIG, 'userdata-damaged-good')
const userData = path.join(RIG, 'userdata-damaged')
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const songs = (await api('search3', { query: '', songCount: 5, albumCount: 0, artistCount: 0 })).searchResult3.song
let s = await launch({ userData: good, fresh: true, size: [1100, 700] })
await s.win.evaluate((l) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 1)
  a.setVolume(44)
}, songs)
await sleep(6500)
await s.close()

const inside = (dir) => (fs.existsSync(path.join(good, dir)) ? fs.readdirSync(path.join(good, dir)).map((f) => path.join(dir, f)) : [])
const files = [...inside('store'), ...inside('library'), 'player-progress.json'].filter((f) => !/-shm$|-wal$/.test(f) && fs.existsSync(path.join(good, f)))
check('the profile has the files to damage', files.length >= 6, files.join(' '))
/** launch() writes the engine's file itself; here it has to stay as it is. */
const write = fs.writeFileSync
const start = async () => {
  fs.writeFileSync = (file, ...rest) => (/audio-engine/.test(String(file)) ? undefined : write(file, ...rest))
  try {
    return await launch({ userData, login: false, size: [1100, 700] })
  } finally {
    fs.writeFileSync = write
  }
}
for (const [i, f] of files.entries()) {
  const how = ['empty', 'cut in half', 'noise'][i % 3]
  fs.rmSync(userData, { recursive: true, force: true })
  fs.cpSync(good, userData, { recursive: true })
  const file = path.join(userData, f)
  const was = fs.readFileSync(file)
  write(file, how === 'empty' ? '' : how === 'noise' ? Buffer.alloc(Math.max(was.length, 64), 7) : was.subarray(0, Math.floor(was.length / 2)))
  try {
    s = await start()
    await sleep(2500)
    const x = await s.win.evaluate(() => {
      const p = window.__cp.player.getState()
      return { signedIn: !document.querySelector('input[name="url"]'), songs: p.songlist.currentList.length, volume: p.playerState.volume, covers: document.querySelectorAll('#main-scroll-area img').length }
    })
    check(`${f}, ${how}: the app starts with everything else in place`, x.signedIn && x.songs === songs.length && x.volume === 44 && x.covers > 0 && !s.errors.length, JSON.stringify(x))
    await s.close()
  } catch (e) {
    check(`${f}, ${how}: the app starts`, false, String(e.message).split('\n')[0])
  }
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
