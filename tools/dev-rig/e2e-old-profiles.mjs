// Real profiles of 0.7.5 open in this version with everything in place
// (0.8.0). 0.7.5 itself makes each one, then this version starts on it:
//   songs     a queue of 5 at the 3rd, paused at 0:20, volume 37, Liquid
//             Glass, some settings; both kinds of saved sign-in
//   podcast   closed while a podcast episode was playing
//   station   closed while an internet radio station was playing
//   german    German chosen as the language
// Usage (from tools/dev-rig, either library):
//   OLD=<0.7.5 build> NEW=<this build> perf/xrun.sh node e2e-old-profiles.mjs
//   KEYRING=1  on a computer with a keyring: the sign-ins move into it, and
//              0.7.5 on the same profile afterwards asks for the password once
import fs from 'node:fs'
import path from 'node:path'
import { endKeyring, keyring, showQuestions } from './lib/keyring.mjs'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const { OLD, NEW, KEYRING } = process.env
if (!OLD || !NEW) throw new Error('OLD= and NEW= built app folders')
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const found = (await api('search3', { query: '', songCount: 400, albumCount: 0, artistCount: 0 })).searchResult3.song
const perf = (await api('search3', { query: 'Perf Song', songCount: 10, albumCount: 0, artistCount: 0 })).searchResult3.song ?? []
const songs = [...perf, ...found.filter((s) => s.duration >= 30)].slice(0, 5)
const bin = (dir) => {
  process.env.ELECTRON_BIN = path.join(dir, 'node_modules/electron/dist/electron')
}
const open = async (dir, name, fresh) => {
  bin(dir)
  const s = await launch({ appDir: dir, userData: path.join(RIG, `userdata-old-${name}`), fresh, login: fresh, size: [1440, 900] })
  await sleep(3000)
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false)).catch(() => {})
  return s
}
const now = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const a = window.__cp.app.getState()
    return {
      signedIn: !document.querySelector('input[name="url"]'),
      list: p.songlist.currentList.map((x) => x.id),
      index: p.songlist.currentSongIndex,
      progress: p.playerProgress.progress,
      playing: p.playerState.isPlaying,
      volume: p.playerState.volume,
      theme: window.__cp.theme.getState().theme,
      hideGenres: a.pages.hideGenresSection,
      backdrop: window.__cp.settings.getState().backdrop,
      bitrate: window.__cp.settings.getState().maxBitRate,
      user: a.data.username,
      token: a.data.password,
      rail: document.querySelector('nav')?.innerText + [...document.querySelectorAll('nav [aria-label]')].map((e) => e.getAttribute('aria-label')).join(' '),
      text: document.body.innerText.slice(0, 400),
      lang: document.documentElement.lang,
      extra: Object.keys(p.songlist).sort().join(','),
      cards: document.querySelectorAll('#main-scroll-area img').length,
    }
  })
/** Common to all: it opens, is signed in, shows pages, plays a song. */
const usable = async (name, s) => {
  const x = await now(s.win)
  check(`${name}: still signed in, Home shows covers`, x.signedIn && x.user === 'admin' && x.cards > 3, `${x.cards} covers`)
  await s.win.evaluate((list) => window.__cp.player.getState().actions.setSongList(list, 0), songs)
  await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(true))
  let went = false
  for (let i = 0; i < 40 && !went; i++) {
    await sleep(250)
    went = (await now(s.win)).progress >= 1
  }
  check(`${name}: a song plays`, went)
  check(`${name}: no page errors`, s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
}

/** What this version has as sign-ins, and where the profile keeps them. */
const signIns = async (name, s, least) => {
  const list = await s.win.evaluate(() => window.__cp.servers.getState().servers.map((d) => d.password))
  const saved = await s.win.evaluate(() => [
    JSON.parse(localStorage.getItem('app_store')).state.data.password,
    ...JSON.parse(localStorage.getItem('clearplay_servers')).state.servers.map((d) => d.password),
  ])
  const file = path.join(RIG, `userdata-old-${name.split(',')[0]}`, 'store/sign-ins.json')
  const good = (p) => /^[0-9a-f]{32}$/.test(p)
  check(`${name}: every saved server still has its sign-in`, list.length >= least && list.every(good), `${list.length}`)
  if (KEYRING)
    check(`${name}: they are in the safe storage and nowhere else`, fs.existsSync(file) && !list.some((p) => fs.readFileSync(file, 'utf8').includes(p)) && saved.every((p) => p === ''))
  else check(`${name}: without a keyring they stay where 0.7.5 had them`, !fs.existsSync(file) && saved.every(good))
}
if (KEYRING) {
  showQuestions()
  await keyring(true)
}

// ---------------------------------------------------------------- songs
let s = await open(OLD, 'songs', true)
// Two addresses of the server, like home and Tailscale.
await s.win.evaluate(() => {
  const d = window.__cp.app.getState().data
  const one = (name, url) => ({ id: `${d.username}@${url}`, name, url, username: d.username, password: d.password, authType: d.authType, protocolVersion: d.protocolVersion, serverType: d.serverType, extensionsSupported: d.extensionsSupported })
  localStorage.setItem('clearplay_servers', JSON.stringify({ state: { servers: [one('Home', d.url), one('Away', d.url.replace('127.0.0.1', 'localhost'))], autoSelectFastest: false }, version: 0 }))
})
await s.win.reload()
await sleep(4000)
await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
await s.win.evaluate((list) => {
  const p = window.__cp.player.getState().actions
  p.setSongList(list, 2)
  p.setVolume(37)
  window.__cp.theme.getState().setTheme('liquid-glass')
  window.__cp.settings.getState().set({ backdrop: 'vivid', maxBitRate: '192' })
  window.__cp.app.getState().pages.setHideGenresSection(true)
}, songs)
await sleep(2500)
await s.win.evaluate(() => {
  window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 20
})
await sleep(1300)
await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
await sleep(1000)
const before = await now(s.win)
await s.close()
s = await open(NEW, 'songs', false)
let x = await now(s.win)
check('songs: the queue and its place', x.list.length === 5 && x.list.join() === before.list.join() && x.index === 2, `${x.list.length} songs, number ${x.index + 1}`)
check('songs: the position', Math.abs(x.progress - before.progress) <= 1, `${before.progress} s → ${x.progress} s`)
check('songs: starts paused', !x.playing)
check('songs: volume, theme, background, bitrate, hidden page', x.volume === 37 && x.theme === 'liquid-glass' && x.backdrop === 'vivid' && x.bitrate === '192' && x.hideGenres === true, JSON.stringify([x.volume, x.theme, x.backdrop, x.bitrate, x.hideGenres]))
await signIns('songs', s, 2)
await usable('songs', s)
await s.close()
s = await open(NEW, 'songs', false)
check('songs: the next start is signed in, too', (await now(s.win)).signedIn)
await signIns('songs, next start', s, 2)
await s.close()
// Back to 0.7.5 with the same profile. It reads its own copy of the queue.
s = await open(OLD, 'songs', false)
x = await now(s.win)
if (KEYRING) {
  const form = await s.win.evaluate(() => ['url', 'username'].map((n) => document.querySelector(`input[name="${n}"]`)?.value))
  check('songs, back to 0.7.5: asks for the password once, address and name are filled in', !x.signedIn && /127\.0\.0\.1:4533/.test(form[0]) && form[1] === 'admin', form.join(', '))
} else check('songs, back to 0.7.5: signed in', x.signedIn && x.cards > 3, `${x.cards} covers`)
check('songs, back to 0.7.5: settings and queue', x.volume === 37 && x.theme === 'liquid-glass' && x.backdrop === 'vivid' && x.list.length === 5, JSON.stringify([x.volume, x.theme, x.backdrop, x.list.length]))
await s.close()

// ---------------------------------------------------------------- podcast, station
for (const kind of ['podcast', 'station']) {
  s = await open(OLD, kind, true)
  await s.win.evaluate((k) => {
    const p = window.__cp.player.getState().actions
    const url = 'http://127.0.0.1:4533/rest/stream?none'
    if (k === 'podcast') {
      window.__cp.app.getState().podcasts.setActive(true)
      const e = (id) => ({ id, title: `Episode ${id}`, audio_url: url, image_url: '', duration: 3000, podcast_id: 'p', podcast: { id: 'p', title: 'Show', author: 'A' } })
      p.setPlayPodcast([e('1'), e('2'), e('3')], 2, 777)
      p.setProgress(777)
    } else p.setPlayRadio([1, 2, 3].map((n) => ({ id: `r${n}`, name: `Station ${n}`, streamUrl: url })), 2)
  }, kind)
  await sleep(1500)
  const had = await s.win.evaluate(() => window.__cp.player.getState().playerState.mediaType)
  await s.close()
  s = await open(NEW, kind, false)
  x = await now(s.win)
  check(`${kind}: the old profile really ended on it`, had === (kind === 'podcast' ? 'podcast' : 'radio'), had)
  check(`${kind}: opens with an empty queue, at the start, not playing`, x.list.length === 0 && x.index === 0 && x.progress === 0 && !x.playing, JSON.stringify([x.list.length, x.index, x.progress, x.playing]))
  check(`${kind}: nothing of it stays in the queue`, !/podcast|radio/.test(x.extra), x.extra)
  await usable(kind, s)
  await s.close()
  // And once more: what this version saved opens, too.
  s = await open(NEW, kind, false)
  x = await now(s.win)
  check(`${kind}: the next start has the new queue`, x.list.length === songs.length, `${x.list.length}`)
  await s.close()
}

// ---------------------------------------------------------------- German, and a password sign-in
s = await open(OLD, 'german', true)
await s.win.evaluate(() => {
  localStorage.setItem('i18nextLng', 'de')
  localStorage.setItem('lang_store', JSON.stringify({ state: { langCode: 'de', langNativeName: 'Deutsch', flag: 'DE' }, version: 1 }))
  // 0.7.5 saved the password itself when the server refused the token once.
  const hex = [...'test1234'].map((c) => c.charCodeAt(0).toString(16)).join('')
  const change = (d) => {
    d.password = `enc:${hex}`
    d.authType = 0
  }
  window.__cp.app.setState((st) => change(st.data))
  // In the list of servers it is saved the same way.
  const d = window.__cp.app.getState().data
  const saved = JSON.parse(localStorage.getItem('clearplay_servers')) ?? { state: { servers: [], autoSelectFastest: false }, version: 0 }
  if (!saved.state.servers.length) saved.state.servers.push({ id: `${d.username}@${d.url}`, name: 'Home', url: d.url, username: d.username, protocolVersion: '1.16.0', serverType: 'navidrome', extensionsSupported: d.extensionsSupported })
  for (const one of saved.state.servers) change(one)
  localStorage.setItem('clearplay_servers', JSON.stringify(saved))
})
await sleep(400)
await s.win.reload()
await sleep(4000)
const german = await now(s.win)
await s.close()
s = await open(NEW, 'german', false)
x = await now(s.win)
check('german: 0.7.5 really was in German, signed in with the password', german.signedIn && german.lang === 'de' && german.token.startsWith('enc:'), `${german.lang}, ${german.token.slice(0, 8)}`)
check('german: English now', x.lang === 'en-US' && !/Bibliothek|Startseite|Suche/.test(x.rail + x.text), x.lang)
check('german: the saved password became a token', /^[0-9a-f]{32}$/.test(x.token), x.token.slice(0, 6))
await signIns('german', s, 1)
await usable('german', s)
await s.close()
if (KEYRING) endKeyring()
process.exit(failed ? 1 : 0)
