// 0.7.1: an existing 0.7.0 profile opens in 0.7.1 with everything in place,
// and going back to 0.7.0 afterwards still works (follow-up §12).
//   1. 0.7.0, new profile: sign in, a queue of 5 songs at the 3rd, at 0:20,
//      volume 37, Liquid Glass; quit.
//   2. 0.7.1 on that profile: the same server, queue, song, position (±1 s),
//      volume and theme; move to 0:30, pause, quit.
//   3. 0.7.0 again: server, queue, song, volume, theme and position (±1 s)
//      still there (0.7.1 writes the position for older versions when
//      playback stops, on a seek, a song change and on quit).
// Usage (from tools/dev-rig):
//   OLD=/tmp/rl-base NEW=/tmp/rl-step7b perf/xrun.sh node profile-compat.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const OLD = process.env.OLD
const NEW = process.env.NEW
assert.ok(OLD && NEW, 'OLD= and NEW= built app folders')
const userData = path.join(RIG, 'userdata-profile-compat')
let failed = 0
let passed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}

const songs = (
  await api('search3', {
    query: 'Perf Song',
    songCount: 10,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song
  .filter((x) => x.artist === 'Perf Rig')
  .sort((a, b) => a.title.localeCompare(b.title))
  .slice(0, 5)
assert.equal(songs.length, 5, 'the rig has 5 "Perf Song" songs')

const open = async (appDir, fresh = false) => {
  const s = await launch({
    userData,
    size: [1440, 900],
    fresh,
    appDir,
    // Only the new profile signs in: later starts must find it signed in.
    login: fresh,
  })
  await sleep(3500)
  await s.win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  return s
}
const state = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return {
      servers: Object.keys(localStorage).filter((k) => /server/i.test(k)),
      list: p.songlist.currentList.map((x) => x.id),
      index: p.songlist.currentSongIndex,
      song: p.songlist.currentSong?.id,
      progress: p.playerProgress.progress,
      volume: p.playerState.volume,
      theme: document.documentElement.classList.contains('liquid-glass')
        ? 'liquid-glass'
        : 'glass',
      loggedIn: !document.querySelector('input[name="url"]'),
    }
  })
const seekTo = async (win, s) => {
  await win.evaluate((x) => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    el.currentTime = x
    window.__cp.player.getState().actions.setProgress(Math.floor(x))
  }, s)
  await sleep(800)
}

// 1. 0.7.0
let s = await open(OLD, true)
await s.win.evaluate(
  ({ list }) => {
    const p = window.__cp.player.getState()
    p.actions.setSongList(list, 2)
    p.actions.setPlayingState(true)
    p.actions.setVolume(37)
  },
  { list: songs },
)
await s.win.evaluate(() =>
  window.__cp.theme.getState().setTheme('liquid-glass'),
)
await sleep(2500)
await seekTo(s.win, 20)
await s.win.evaluate(() =>
  window.__cp.player.getState().actions.setPlayingState(false),
)
await sleep(1500)
const v070 = await state(s.win)
console.log('      0.7.0 before quitting:', JSON.stringify(v070))
await s.close()

// 2. 0.7.1
s = await open(NEW)
await sleep(1500)
const v071 = await state(s.win)
console.log('      0.7.1 on that profile:', JSON.stringify(v071))
await t('0.7.1 opens the 0.7.0 profile signed in', async () => {
  assert.ok(v071.loggedIn, 'no player: not signed in')
})
await t('0.7.1: same queue, same song', async () => {
  assert.deepEqual(v071.list, v070.list)
  assert.equal(v071.index, v070.index)
  assert.equal(v071.song, v070.song)
})
await t('0.7.1: same position (±1 s), volume and theme', async () => {
  assert.ok(
    Math.abs(v071.progress - v070.progress) <= 1,
    `${v071.progress} vs ${v070.progress}`,
  )
  assert.equal(v071.volume, 37)
  assert.equal(v071.theme, 'liquid-glass')
})
await s.win.evaluate(() =>
  window.__cp.player.getState().actions.setPlayingState(true),
)
await sleep(1500)
await seekTo(s.win, 30)
await s.win.evaluate(() =>
  window.__cp.player.getState().actions.setPlayingState(false),
)
await sleep(1500)
await s.close()

// 3. Back to 0.7.0
s = await open(OLD)
await sleep(1500)
const back = await state(s.win)
console.log('      0.7.0 again:', JSON.stringify(back))
await t(
  'back in 0.7.0: signed in, same queue, song, volume, theme',
  async () => {
    assert.ok(back.loggedIn)
    assert.deepEqual(back.list, v070.list)
    assert.equal(back.song, v070.song)
    assert.equal(back.volume, 37)
    assert.equal(back.theme, 'liquid-glass')
  },
)
await t('back in 0.7.0: resumes where 0.7.1 stopped (±1 s)', async () => {
  assert.ok(Math.abs(back.progress - 30) <= 1, `${back.progress} vs 30`)
})
await s.close()

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
