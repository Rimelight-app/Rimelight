// The mini player (0.8.1) and the main window always say the same: after play,
// skip, seek, like, shuffle, repeat, volume, the end of a song, an empty
// queue, a server that is away, sign-out and another server. Every setting
// works at once and after a restart. Fast clicks and 50 times open and close
// leave nothing behind.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-mini.mjs
//   ENGINE=mpv for the other sound engine
import { execFileSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { api, ENGINE, launch, login, ND, RIG, sleep } from './perf/lib.mjs'
import { mainWindow, miniWindow, openMini, resizeMini, shown, until } from './lib/mini.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
  if (!ok) failed++
}

// The way to the server, which can be cut.
const target = new URL(ND)
const open = new Set()
const road = net.createServer((a) => {
  const b = net.connect(Number(target.port), target.hostname)
  for (const x of [a, b]) {
    open.add(x)
    x.on('error', () => {})
    x.on('close', () => {
      open.delete(x)
      a.destroy()
      b.destroy()
    })
  }
  a.pipe(b).pipe(a)
})
const PORT = 4700 + (process.pid % 200)
const listen = () => new Promise((r) => road.listen(PORT, '127.0.0.1', r))
const cut = () =>
  new Promise((r) => {
    road.close(r)
    for (const x of open) x.destroy()
  })
await listen()
const URL_ = `http://127.0.0.1:${PORT}`

const albumSongs = async (name) => {
  const { album } = (await api('search3', { query: name, songCount: 0, artistCount: 0 })).searchResult3
  return (await api('getAlbum', { id: album[0].id })).album.song
}
const songs = await albumSongs('Neon Tides')
const others = await albumSongs('Cold Harbour')
await api('unstar', { id: songs.map((x) => x.id) }).catch(() => {})

const userData = path.join(RIG, `userdata-mini-${ENGINE}`)
let s = await launch({ size: [1300, 820], userData, fresh: true, login: false })
await login(s.win, URL_)
let { win } = s

const app = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const { currentSong, currentList, currentSongIndex } = p.songlist
    return {
      title: currentSong.title ?? null,
      artist: currentSong.artist ?? '',
      playing: p.playerState.isPlaying,
      starred: typeof currentSong.starred === 'string',
      shuffle: p.playerState.isShuffleActive,
      loop: p.playerState.loopState,
      volume: p.playerState.volume,
      progress: p.playerProgress.progress,
      duration: p.playerState.currentDuration,
      next: currentList.slice(currentSongIndex + 1, currentSongIndex + 4).map((x) => `${x.title} · ${x.artist}`),
      index: currentSongIndex,
    }
  })
const seconds = (text) => text?.split(' / ')[0].split(':').reduce((a, b) => a * 60 + Number(b), 0)
/** Both windows say the same. */
const same = async (mini) => {
  let a
  let b
  const ok = await until(async () => {
    a = await app()
    b = await shown(mini)
    return (
      a.title === b.title &&
      a.artist === b.artist &&
      b.play === (a.playing ? 'Pause' : 'Play') &&
      (b.liked === null || a.starred === b.liked) &&
      a.shuffle === b.shuffle &&
      (a.title === null || Math.abs(seconds(b.times) - a.progress) <= 1.5) &&
      (a.loop !== 0 || JSON.stringify(a.next) === JSON.stringify(b.rows))
    )
  }, 6000)
  return ok ? true : { app: a, mini: b }
}
const agree = async (name, mini) => {
  const r = await same(mini)
  check(name, r === true, r)
}
const player = (what, ...args) => win.evaluate(([w, a]) => {
  window.__cp.player.getState().actions[w](...a)
}, [what, args])
const at = (id) => `[data-testid=${id}]`
const press = (mini, id) => mini.locator(at(id)).click()
const setting = (patch) => win.evaluate((p) => {
  const { set, miniPlayer } = window.__cp.settings.getState()
  set({ miniPlayer: { ...miniPlayer, ...p } })
}, patch)

const errors = []
const watch = (mini) => {
  mini.on('pageerror', (e) => errors.push(String(e)))
  mini.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return mini
}
/** The page has nothing of the server but pictures. */
const secrets = (mini) =>
  mini.evaluate(() => {
    const all = document.documentElement.outerHTML
    return { http: /https?:\/\/(?!www\.w3\.org)/.test(all), token: /[?&][ts]=/.test(all), stored: localStorage.length, asked: performance.getEntriesByType('resource').filter((r) => /^http/.test(r.name)).length }
  })

try {
  check('without a song the button is off', await win.locator(at('player-mini-button')).isDisabled())
  await player('setSongList', songs, 1)
  await until(async () => (await app()).playing && (await app()).progress >= 1)

  // ---------------------------------------------------------------- opening
  await win.evaluate(() => document.activeElement?.blur())
  let mini = watch(await openMini(s))
  await resizeMini(s, 340, 124)
  // While the desktop takes the window over, for up to 10 ms, it says "at 0,0,
  // not on top". What counts is what it is then, and that it stays so.
  await until(async () => (await miniWindow(s)).onTop, 2000).catch(() => {})
  await sleep(500)
  let w = await miniWindow(s)
  const area = await s.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  check('it opens at the bottom right, 340x124', w.width === 340 && w.height === 124 && Math.abs(area.x + area.width - w.x - w.width - 12) <= 1 && Math.abs(area.y + area.height - w.y - w.height - 12) <= 1, { w, area })
  check('it stays on top and does not take the keyboard', w.onTop && !w.focused, w)
  check('Rimelight is minimized', Boolean(await until(async () => (await mainWindow(s)).minimized)), await mainWindow(s))
  await agree('it shows what plays', mini)
  check('with its cover', Boolean(await until(async () => (await shown(mini)).covers === 1)))
  // Tall enough for everything from here on.
  await resizeMini(s, 300, 600)

  // ----------------------------------------------- what is done in the mini player
  await press(mini, 'mini-play')
  check('pause', Boolean(await until(async () => !(await app()).playing)))
  await agree('both say paused', mini)
  await press(mini, 'mini-play')
  await until(async () => (await app()).playing)
  await agree('both say playing', mini)
  await press(mini, 'mini-next')
  check('next', Boolean(await until(async () => (await app()).index === 2)))
  await agree('both have the next song', mini)
  await sleep(300)
  await press(mini, 'mini-previous')
  await until(async () => (await app()).index === 1)
  await agree('both have the previous song', mini)
  await press(mini, 'mini-like')
  check('a like reaches the server', Boolean(await until(async () => (await api('getSong', { id: songs[1].id })).song.starred)))
  await agree('both show the like', mini)
  await press(mini, 'mini-like')
  check('and is taken back', Boolean(await until(async () => !(await api('getSong', { id: songs[1].id })).song.starred)))
  await agree('both show no like', mini)
  await mini.locator(at('mini-next-song')).nth(1).click()
  check('a click on the second next song plays that one', Boolean(await until(async () => (await app()).index === 3)))
  await agree('both have that song', mini)

  // Seeking: one click, and a drag that ends outside.
  const line = async () => mini.locator(at('mini-seek')).boundingBox()
  const b = await line()
  await mini.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  const half = await until(async () => {
    const a = await app()
    return Math.abs(a.progress - a.duration / 2) <= 2 && a
  })
  check('a click in the middle of the line goes to the middle of the song', Boolean(half), await app())
  await agree('both are there', mini)
  await mini.mouse.move(b.x + b.width / 2, b.y + 6)
  await mini.mouse.down()
  await mini.mouse.move(b.x + b.width / 4, b.y - 40, { steps: 4 })
  const held = await app()
  await mini.mouse.up()
  const quarter = await until(async () => {
    const a = await app()
    return Math.abs(a.progress - a.duration / 4) <= 2
  })
  check('a drag seeks once, when it is let go', held.progress > held.duration * 0.4 && Boolean(quarter), { held, now: await app() })

  // Quick clicks: pressed and let go within 2 ms, as a tap on a touchpad.
  const missed = []
  for (let i = 0; i < 30; i++) {
    const part = i % 2 ? 0.25 : 0.6
    await mini.mouse.click(b.x + b.width * part, b.y + b.height / 2)
    const there = await until(async () => {
      const a = await app()
      return Math.abs(a.progress - a.duration * part) <= 2
    }, 1200)
    if (!there) missed.push([i, part, await app()])
    await sleep(200)
    if (i === 9 || i === 19) {
      // Another song in between: it once took a stuck line with it.
      await player('setSongList', songs, i === 19 ? 3 : 2)
      await until(async () => (await app()).index === (i === 19 ? 3 : 2))
      await sleep(500)
    }
  }
  check('30 quick clicks on the line: 30 seeks', missed.length === 0, missed.map(([i, part, a]) => [i, part, a.index, a.progress, a.duration]))
  // Keys.
  await mini.locator('body').press('Space')
  check('Space pauses', Boolean(await until(async () => !(await app()).playing)))
  await mini.locator('body').press('Space')
  await until(async () => (await app()).playing)
  await mini.keyboard.press('Control+ArrowRight')
  check('Ctrl+→ is next', Boolean(await until(async () => (await app()).index === 4)))
  await sleep(300)
  await mini.keyboard.press('Control+ArrowLeft')
  check('Ctrl+← is previous', Boolean(await until(async () => (await app()).index === 3)))
  await mini.keyboard.press('Control+s')
  check('Ctrl+S shuffles, and it says so', Boolean(await until(async () => (await app()).shuffle && (await shown(mini)).said === 'Shuffle on')), await shown(mini))
  await agree('both show the shuffled songs', mini)
  await mini.keyboard.press('Control+s')
  await until(async () => !(await app()).shuffle)
  await agree('and the order of before', mini)
  for (const said of ['Repeat all', 'Repeat one', 'Repeat off']) {
    await mini.keyboard.press('Control+r')
    check(`Ctrl+R: ${said}`, Boolean(await until(async () => (await shown(mini)).said === said)), await shown(mini))
  }
  await win.evaluate(() => window.__cp.player.getState().actions.setVolume(50))
  await mini.keyboard.press('Control+ArrowUp')
  const step = (await until(async () => (await app()).volume > 50 && (await app()).volume)) - 50
  check('Ctrl+↑ is louder, and it says so', step > 0 && Boolean(await until(async () => (await shown(mini)).said === `Volume ${50 + step}`)), await shown(mini))

  // The wheel.
  await mini.mouse.move(150, 200)
  await mini.mouse.wheel(0, 120)
  check('the wheel changes the volume by the bar’s step', Boolean(await until(async () => (await app()).volume === 50)), await app())
  for (let i = 0; i < 6; i++) await mini.mouse.wheel(0, -8)
  await sleep(300)
  check('six small steps of a touchpad are one', (await app()).volume === 50 + step, await app())

  // ------------------------------------------------- what is done in the app
  await win.evaluate(() => window.__cp.player.getState().actions.setVolume(80))
  await player('togglePlayPause')
  await until(async () => !(await app()).playing)
  await agree('paused in the app', mini)
  await player('playNextSong')
  await until(async () => (await app()).index === 4)
  await agree('the next song in the app', mini)
  await player('toggleShuffle')
  await agree('shuffled in the app', mini)
  await player('toggleShuffle')
  await win.evaluate(() => {
    const p = window.__cp.player.getState()
    p.playerState.audioPlayerRef.currentTime = 20
    p.actions.setProgress(20)
  })
  await agree('a seek in the app while it is paused', mini)
  check('the last songs: only as many rows as there are', JSON.stringify((await shown(mini)).rows) === JSON.stringify((await app()).next) && (await app()).next.length === 2, await app())
  await player('toggleLoop')
  const wraps = await until(async () => (await shown(mini)).rows.length === 3 && (await shown(mini)).rows)
  check('with Repeat all the list goes on from its start', wraps?.[2] === `${songs[0].title} · ${songs[0].artist}`, wraps)
  await player('toggleLoop')
  await player('toggleLoop')

  // ----------------------------------------------------- only when it changes
  await player('setSongList', songs, 0)
  await until(async () => (await app()).playing && (await app()).progress >= 2)
  await sleep(700)
  await s.app.evaluate(({ ipcMain }) => {
    globalThis.__sent = 0
    ipcMain.on('mini-state', () => globalThis.__sent++)
  })
  const before = seconds((await shown(mini)).times)
  await sleep(6000)
  const sent = await s.app.evaluate(() => globalThis.__sent)
  const after = seconds((await shown(mini)).times)
  check('its time goes on by itself, with next to no messages', after - before >= 5 && after - before <= 7 && sent <= 2, { before, after, sent })

  // The end of a song. The lyrics line is the app's.
  const words = await win.evaluate(() => {
    const q = window.__cp.queryClient.getQueryCache().getAll().filter((x) => JSON.stringify(x.queryKey).includes('lyrics'))
    return q.map((x) => x.state.data?.value).filter(Boolean).join('\n')
  })
  const sung = (await shown(mini)).lyrics
  check('the lyrics line is one of this song’s', Boolean(sung) && words.includes(sung), sung)
  await win.evaluate(() => {
    const p = window.__cp.player.getState()
    const to = p.playerState.currentDuration - 3
    p.playerState.audioPlayerRef.currentTime = to
    p.actions.setProgress(to)
  })
  check('at the end of a song the next one comes', Boolean(await until(async () => (await app()).index === 1 && (await app()).playing, 12_000)), await app())
  await agree('in both', mini)

  // --------------------------------------------------------------- settings
  await setting({ lyrics: false })
  check('Lyrics off: at once', Boolean(await until(async () => (await shown(mini)).lyrics === null)))
  await setting({ nextSongs: false })
  check('Next songs off: at once', Boolean(await until(async () => (await shown(mini)).rows.length === 0)))
  await setting({ wheelVolume: false })
  await sleep(200)
  const loud = (await app()).volume
  await mini.mouse.wheel(0, 120)
  await sleep(300)
  check('Scroll wheel off: nothing happens, and nothing is said', (await app()).volume === loud && (await shown(mini)).said === null, await app())
  await press(mini, 'mini-pin')
  check('the pin is the setting', (await until(async () => !(await miniWindow(s)).onTop)) && (await win.evaluate(() => window.__cp.settings.getState().miniPlayer.keepOnTop)) === false)
  check('and shows it', !(await shown(mini)).pinned)
  await setting({ keepOnTop: true, nextSongs: true, lyrics: true })
  check('Keep on top in the settings: at once', Boolean(await until(async () => (await miniWindow(s)).onTop && (await shown(mini)).pinned)))
  for (const [theme, backdrop] of [['liquid-glass', 'normal'], ['liquid-glass', 'dim'], ['glass', 'vivid']]) {
    await win.evaluate(([t, b]) => {
      window.__cp.theme.getState().setTheme(t)
      window.__cp.settings.getState().set({ backdrop: b })
    }, [theme, backdrop])
    check(`${theme}, ${backdrop}: at once`, Boolean(await until(() => mini.evaluate((t) => document.documentElement.classList.contains('liquid-glass') === (t === 'liquid-glass'), theme))))
  }
  const own = await secrets(mini)
  check('its page has no address, no token, no storage, and asked nobody', !own.http && !own.token && own.stored === 0 && own.asked === 0, own)

  // ------------------------------------------------------------- a new page
  await win.reload()
  await win.waitForLoadState('domcontentloaded')
  await until(async () => await win.evaluate(() => Boolean(window.__cp?.player)), 15_000)
  await sleep(2500)
  await agree('after the main window has loaded again', mini)

  // ----------------------------------------------------------------- closing
  await win.evaluate(() => window.__cp.settings.getState().set({ miniPlayer: {} }))
  await player('setSongList', songs, 1)
  await until(async () => (await app()).playing)
  const gone = async () => (await miniWindow(s)) === null
  const back = async () => {
    const m = await mainWindow(s)
    return !m.minimized && m.visible
  }
  const returns = async (name, how) => {
    await how()
    check(`${name}: Rimelight is back and the mini player is gone`, Boolean(await until(async () => (await gone()) && (await back()))), { main: await mainWindow(s), mini: await miniWindow(s) })
  }
  await returns('Back', () => press(mini, 'mini-back'))
  mini = watch(await openMini(s, 'keys'))
  w = await miniWindow(s)
  check('Ctrl+M opens it, as large as it was', w.width === 300 && w.height === 600, w)
  await returns('Ctrl+M in the mini player', () => mini.keyboard.press('Control+m').catch(() => {}))
  mini = watch(await openMini(s))
  await returns('a double click on the cover', () => mini.mouse.dblclick(150, 120))
  await setting({ minimizeMain: false })
  mini = watch(await openMini(s))
  await sleep(500)
  const page = await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /mini\.html/.test(x.webContents.getURL()))?.getBackgroundColor())
  check('its window is dark before anything is drawn, not white', Number.parseInt(page?.slice(1, 3), 16) < 0x30, page)
  check('without "Minimize Rimelight" it stays', !(await mainWindow(s)).minimized)
  check('the button in the bar says that it is open', (await win.getAttribute(at('player-mini-button'), 'aria-pressed')) === 'true')
  await win.keyboard.press('Control+m')
  check('Ctrl+M in Rimelight closes it', Boolean(await until(gone)))
  check('and the button says so', (await until(async () => (await win.getAttribute(at('player-mini-button'), 'aria-pressed')) === 'false')) === true)
  await setting({ minimizeMain: true })

  // Again and again.
  const processes = () => execFileSync('ps', ['-eo', 'args']).toString().split('\n').filter((l) => l.includes(userData)).length
  const count = processes()
  await setting({ minimizeMain: false })
  for (let i = 0; i < 50; i++) {
    await win.evaluate(() => window.api.mini.toggle())
    await until(async () => (await miniWindow(s))?.visible)
    await win.evaluate(() => window.api.mini.toggle())
    await until(gone)
  }
  await until(async () => processes() <= count, 10_000)
  check('50 times open and close: no window and no process left', (await gone()) && processes() <= count, { count, now: processes() })
  // Without waiting for anything.
  for (let i = 0; i < 25; i++) {
    await win.evaluate(() => window.api.mini.toggle())
    await sleep(i * 9)
  }
  await sleep(2500)
  const windows = await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
  check('25 times as fast as it goes: one mini player', windows === 1 && Boolean(await miniWindow(s)), { windows })
  mini = watch(s.app.windows().filter((x) => /mini\.html/.test(x.url())).at(-1))
  await resizeMini(s, 300, 600)
  await agree('which shows what plays', mini)

  // 50 fast clicks.
  await player('setSongList', songs, 1)
  await until(async () => (await app()).playing)
  await mini.evaluate(() => {
    for (let i = 0; i < 25; i++) {
      document.querySelector('[data-testid=mini-play]').click()
      document.querySelector('[data-testid=mini-next]').click()
    }
  })
  await sleep(2500)
  await agree('after 50 fast clicks', mini)

  // -------------------------------------------------- nothing to play, no server
  await player('clearPlayerState')
  const empty = await until(async () => {
    const m = await shown(mini)
    return m.title === null && !m.canPlay && !m.next && !m.previous && m.rows.length === 0 && m.lyrics === null && m
  })
  check('an empty queue: it says that nothing plays', Boolean(empty) && (await mini.textContent('.mini-title')) === 'No song playing', await shown(mini))
  check('and it can still be closed from the bar', await win.locator(at('player-mini-button')).isEnabled())
  await player('setSongList', others, 0)
  await agree('songs again', mini)
  await cut()
  await player('playNextSong')
  await sleep(2500)
  await agree('the server is away', mini)
  await listen()
  await player('setSongList', others, 2)
  await until(async () => (await app()).playing, 15_000)
  await agree('the server is back', mini)

  // Sign out, then another server.
  await win.locator('header button[aria-haspopup="menu"]').last().click()
  await win.getByRole('menuitem', { name: /log ?out/i }).click()
  await win.locator('[role=alertdialog] button').last().click()
  await sleep(2500)
  const out = await shown(mini)
  check('signed out: nothing plays, nothing is left of the song', out.title === null && out.rows.length === 0 && !out.canPlay, out)
  await login(win, ND)
  await until(async () => await win.evaluate(() => Boolean(document.querySelector('[data-testid=player-mini-button]'))), 20_000)
  await player('setSongList', songs, 2)
  await until(async () => (await app()).playing, 15_000)
  await agree('another server', mini)
  check('with its cover', Boolean(await until(async () => (await shown(mini)).covers >= 1)))

  // ------------------------------------------------------------ after a restart
  await setting({ lyrics: false, nextSongs: false, keepOnTop: false, minimizeMain: false, wheelVolume: true, snap: true, allWorkspaces: true })
  await resizeMini(s, 460, 220)
  await sleep(600)
  await s.app.evaluate(({ BrowserWindow }) => {
    const m = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /mini\.html/.test(x.webContents.getURL()))
    m.setPosition(90, 70)
  })
  await sleep(700)
  check('no errors in either page', errors.length === 0 && s.csp.length === 0, [...errors, ...s.csp])
  await s.close()
  s = await launch({ size: [1300, 820], userData, login: false })
  win = s.win
  await until(async () => await win.evaluate(() => Boolean(document.querySelector('[data-testid=player-mini-button]') && window.__cp)), 20_000)
  await sleep(1500)
  await player('setSongList', songs, 0)
  await until(async () => (await app()).playing)
  mini = watch(await openMini(s))
  w = await miniWindow(s)
  check('after a restart: its size and place', w.width === 460 && w.height === 220 && Math.abs(w.x - 90) <= 2 && Math.abs(w.y - 70) <= 2, w)
  check('not on top, and Rimelight stays', !w.onTop && !(await mainWindow(s)).minimized, w)
  await resizeMini(s, 300, 600)
  await sleep(500)
  const quiet = await shown(mini)
  check('no lyrics and no next songs', quiet.lyrics === null && quiet.rows.length === 0, quiet)

  // The page of the settings, and Reset.
  await win.evaluate(() => window.__cp.settings.getState().set({ miniPlayer: {} }))
  await win.keyboard.press('Control+,')
  await win.getByRole('button', { name: /desktop/i }).first().click()
  await win.locator(at('mini-lyrics-switch')).click()
  check('the switch in Settings works at once', Boolean(await until(async () => (await shown(mini)).lyrics === null)))
  await win.locator(at('mini-lyrics-switch')).click()
  await win.locator(at('mini-reset')).click()
  const first = await until(async () => {
    const x = await miniWindow(s)
    return x.width === 340 && x.height === 124 && x
  })
  check('Reset: 340x124 at the bottom right', Boolean(first) && Math.abs(area.x + area.width - first.x - 352) <= 1, first)

  // Closing Rimelight closes both.
  const ended = new Promise((r) => s.app.process().once('exit', () => r(true)))
  await s.app.evaluate(({ BrowserWindow, webContents }) => {
    BrowserWindow.fromWebContents(webContents.getAllWebContents().find((c) => /index\.html/.test(c.getURL()))).close()
  })
  check('closing Rimelight ends both', await Promise.race([ended, sleep(8000).then(() => false)]))
  check('and nothing is left', (await until(() => processes() === 0, 5000)) === true, processes())
  check('no errors', errors.length === 0 && s.csp.length === 0, [...errors, ...s.csp])
} catch (e) {
  check('the script ran to its end', false, String(e?.stack ?? e))
} finally {
  await s.close()
  await cut().catch(() => {})
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
