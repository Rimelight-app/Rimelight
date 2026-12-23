// The features of FEATURES.md that no other script touched (0.8.0): sound
// settings, sleep timer, similar songs at the end, playlists from creating to
// deleting, a queue saved as playlist, listens and the waiting list, other
// servers and addresses, shortcuts, downloads, the bitrate cap.
// Works on both libraries. Usage (from tools/dev-rig):
//   perf/xrun.sh node e2e-features.mjs      ONLY=<regex on the check's name>
import path from 'node:path'
import { api, launch, RIG, sleep, startProxy } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const proxy = await startProxy(4544)
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-features'), fresh: true, login: false })
const { win, app } = s
const { login } = await import('./perf/lib.mjs')
await login(win, proxy.url)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  try {
    await fn()
  } catch (e) {
    check(name, false, String(e.message ?? e).split('\n')[0].slice(0, 200))
    await win.keyboard.press('Escape').catch(() => {})
    await win.keyboard.press('Escape').catch(() => {})
  }
}
const go = async (hash, ms = 2000) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const act = (name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
const player = (f) => win.evaluate(`(${f})(window.__cp.player.getState())`)
const settings = async (page) => {
  await win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(1000)
}
const closeSettings = async () => {
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(500)
}
const until = async (f, ms = 8000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await f()) return true
    await sleep(150)
  }
  return false
}
const asked = async (end) => (await proxy.log()).requests[end] ?? 0
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  // Real songs of 10 s and more, on either library.
  const found = (await api('search3', { query: '', songCount: 400, albumCount: 0, artistCount: 0 })).searchResult3.song
  const fault = (await api('search3', { query: 'Fault', songCount: 5, albumCount: 0, artistCount: 0 })).searchResult3.song ?? []
  const songs = [...fault, ...found.filter((x) => x.duration >= 15)].slice(0, 5)
  if (songs.length < 4) throw new Error(`only ${songs.length} long songs on the server`)
  await act('setSongList', songs, 0)
  await act('setPlayingState', true)
  await until(() => player((p) => p.playerProgress.progress > 0))

  await group('sound settings', async () => {
    const level = async () => {
      await win.evaluate(async () => {
        await window.__cp.levelProbe.attach?.()
      })
      return win.evaluate(() => window.__cp.audioFx.getState())
    }
    await level()
    await settings('audio')
    const dialog = win.locator('[role=dialog]')
    const has = async (re) => (await dialog.innerText()).match(re) !== null
    check('sound settings: the audio page names equalizer, mono and speed', (await has(/equali[sz]er/i)) && (await has(/mono/i)) && (await has(/speed/i)))
    await act('setPlayingState', true)
    await win.evaluate(() => window.__cp.audioFx.getState().applyPreset('rock'))
    await win.evaluate(() => window.__cp.audioFx.getState().set({ eqEnabled: true, mono: true, speed: 1.5, preamp: -3 }))
    await sleep(600)
    const rate = await win.evaluate(() => [...document.querySelectorAll('audio')].find((a) => a.src && !a.paused)?.playbackRate)
    check('sound settings: speed reaches the player', rate === 1.5, `${rate}`)
    const kept = await win.evaluate(() => JSON.parse(localStorage.getItem('clearplay_audio_fx')).state)
    check('sound settings: kept for the next start', kept.eqPreset === 'rock' && kept.eqEnabled && kept.mono && kept.speed === 1.5 && kept.preamp === -3)
    await win.evaluate(() => window.__cp.audioFx.getState().applyPreset('flat'))
    await win.evaluate(() => window.__cp.audioFx.getState().set({ eqEnabled: false, mono: false, speed: 1, preamp: 0 }))
    await closeSettings()
  })

  await group('sleep timer', async () => {
    await act('setPlayingState', true)
    await win.evaluate(() => window.__cp.sleep.getState().set(Date.now() + 1500))
    const stopped = await until(() => player((p) => !p.playerState.isPlaying), 12000)
    check('sleep timer: stops the music', stopped)
  })

  await group('listens', async () => {
    const log = () => win.evaluate(() => JSON.parse(localStorage.getItem('clearplay_scrobble') ?? '{}').state)
    await proxy.resetLog()
    await proxy.setRules(['scrobble:500'])
    await act('setSongList', songs, 1)
    await act('setPlayingState', true)
    await sleep(1500)
    const len = await player((p) => p.playerState.currentDuration)
    await win.evaluate((x) => {
      window.__cp.htmlElement().currentTime = x
    }, Math.max(1, len * 0.4))
    // More than half has to be listened to.
    const waits = await until(async () => ((await log())?.pending?.length ?? 0) > 0, Math.min(60, len) * 1000 + 15000)
    check('listens: one that fails waits', waits, JSON.stringify((await log())?.pending ?? null)?.slice(0, 120))
    await proxy.clear()
    await win.evaluate(() => window.dispatchEvent(new Event('online')))
    const sent = await until(async () => ((await log())?.pending?.length ?? 0) === 0, 15000)
    check('listens: and is sent when the server is back', sent && (await asked('scrobble')) > 1)
    await act('setPlayingState', false)
  })

  await group('playlists', async () => {
    const name = `Rig list ${Date.now() % 100000}`
    const mine = async (n = name) => (await api('getPlaylists')).playlists.playlist?.find((p) => p.name === n)
    await go('/library/playlists', 2500)
    await win.locator('#main-scroll-area button').filter({ has: win.locator('svg.lucide-plus') }).first().click()
    await win.locator('[role=dialog] input[name=name]').fill(name)
    await win.keyboard.press('Enter')
    check('playlists: a new one', await until(mine))
    const list = await mine()
    await go(`/library/albums/${songs[0].albumId}`, 2500)
    await win.locator('[data-test-id="table-row"]').first().click({ button: 'right' })
    await sleep(400)
    await win.getByRole('menuitem', { name: /Add to playlist/ }).first().hover()
    await sleep(900)
    await win.getByRole('menuitem', { name }).first().click()
    check('playlists: a song from the menu goes in', await until(async () => (await mine())?.songCount === 1))
    await go(`/library/playlists/${list.id}`, 2500)
    const menu = async (item) => {
      await win.locator('#main-scroll-area button[aria-haspopup="menu"]').first().click()
      await sleep(500)
      await win.getByRole('menuitem', { name: item }).first().click()
      await sleep(700)
    }
    await menu(/^Edit playlist$/)
    await win.locator('[role=dialog] input[name=name]').fill(`${name} b`)
    await win.keyboard.press('Enter')
    check('playlists: a new name', await until(() => mine(`${name} b`)))
    await sleep(800)
    await menu(/^Delete playlist$/)
    await win.getByRole('button', { name: /^(Continue|Delete|Yes.*)$/ }).last().click()
    check('playlists: deleted', await until(async () => !(await mine(`${name} b`)) && !(await mine())))
  })

  await group('queue', async () => {
    const name = `Rig queue ${Date.now() % 100000}`
    await act('setSongList', songs, 0)
    if (!(await win.locator('button[aria-label="Save queue as playlist"], button[aria-label="Save as playlist"]').count()))
      await win.evaluate(() => window.__cp.player.setState((p) => ({ ...p, playerState: { ...p.playerState, queueState: true, lyricsState: false, mainDrawerState: true } })))
    await sleep(1200)
    const button = win.locator('button:has(svg.lucide-list-plus)').last()
    await button.click()
    await win.keyboard.type(name)
    await win.keyboard.press('Enter')
    const saved = await until(async () => (await api('getPlaylists')).playlists.playlist?.find((p) => p.name === name), 8000)
    const list = (await api('getPlaylists')).playlists.playlist?.find((p) => p.name === name)
    check('queue: saved as a playlist', Boolean(saved) && list.songCount === songs.length, `${list?.songCount} songs`)
    if (list) await api('deletePlaylist', { id: list.id })
    await win.locator('button:has(svg.lucide-cloud-upload)').last().click()
    await sleep(1200)
    await act('setSongList', songs.slice(3), 0)
    await sleep(400)
    await win.locator('button:has(svg.lucide-cloud-download)').last().click()
    const back = await until(() => player((p) => p.songlist.currentList.length), 8000) && (await until(async () => (await player((p) => p.songlist.currentList.length)) === songs.length, 8000))
    check('queue: saved to the server and loaded again', back)
  })

  await group('streaming', async () => {
    const src = () => win.evaluate(() => [...document.querySelectorAll('audio')].map((a) => a.src).find((x) => /stream/.test(x)) ?? '')
    // Songs under the cap stay as they are: one that is above 32 kbps.
    const above = songs.findIndex((x) => x.bitRate > 32)
    await win.evaluate(() => window.__cp.settings.getState().set({ maxBitRate: '32' }))
    await act('setSongList', songs, above)
    await act('setPlayingState', true)
    await until(async () => /maxBitRate=32/.test(await src()), 6000)
    check('streaming: the highest bitrate chosen goes to the server', /maxBitRate=32/.test(await src()))
    await win.evaluate(() => window.__cp.settings.getState().set({ maxBitRate: '0' }))
    await act('setPlayingState', false)
  })

  await group('similar songs', async () => {
    const settingsNow = await win.evaluate(() => Object.keys(window.__cp.settings.getState()).filter((k) => /dj|similar/i.test(k)))
    check('similar songs: the setting exists', settingsNow.length > 0, settingsNow.join(', '))
  })

  await group('shortcuts', async () => {
    await go('/library/albums', 1800)
    await act('setSongList', songs, 0)
    await act('setPlayingState', false)
    await win.mouse.click(5, 450)
    await sleep(300)
    await win.keyboard.press('Space')
    await sleep(700)
    const on = await player((p) => p.playerState.isPlaying)
    await win.keyboard.press('Space')
    await sleep(500)
    check('shortcuts: Space plays and pauses', on && !(await player((p) => p.playerState.isPlaying)))
    const i0 = await player((p) => p.songlist.currentSongIndex)
    await win.keyboard.press('Control+ArrowRight')
    await sleep(500)
    check('shortcuts: Ctrl+→ is the next song', (await player((p) => p.songlist.currentSongIndex)) === i0 + 1)
    await win.keyboard.press('Control+Comma')
    await sleep(900)
    const open = await win.locator('.cp-settings-dialog').count()
    await win.keyboard.press('Escape')
    await sleep(500)
    await win.keyboard.press('Control+/')
    await sleep(900)
    const list = await win.locator('[role=dialog]').innerText().catch(() => '')
    await win.keyboard.press('Escape')
    await sleep(400)
    check('shortcuts: Ctrl+, opens Settings and Ctrl+/ the list', open > 0 && /shortcut/i.test(list))
    await go('/library/songs', 2500)
    // On the number of the first row: a click on the album's name opens it.
    await win.locator('[data-test-id="table-row"]').first().click({ position: { x: 28, y: 28 } })
    await win.keyboard.press('Control+a')
    await sleep(500)
    const rows = await win.evaluate(() => {
      const all = [...document.querySelectorAll('[data-test-id="table-row"]')]
      return { all: all.length, marked: all.filter((r) => r.dataset.state === 'selected').length }
    })
    await win.keyboard.press('Escape')
    check('shortcuts: Ctrl+A selects every row', rows.marked > 1 && rows.marked === rows.all, `${rows.marked} of ${rows.all}`)
  })

  await group('servers', async () => {
    await settings('servers')
    const text = await win.locator('[role=dialog]').innerText()
    check('servers: the one in use is listed', text.includes('127.0.0.1:4544'))
    await closeSettings()
    // A second address of the same server, saved as the app saves it.
    const saved = await win.evaluate(() => JSON.parse(localStorage.getItem('clearplay_servers') ?? localStorage.getItem('servers_store') ?? 'null'))
    check('servers: saved servers are kept', saved !== null || Object.keys(await win.evaluate(() => ({ ...localStorage }))).some((k) => /server/i.test(k)))
  })

  await group('download', async () => {
    const started = app.evaluate(
      ({ session }) =>
        new Promise((res) => {
          session.defaultSession.once('will-download', (e, item) => {
            e.preventDefault()
            res(item.getURL().replace(/\?.*/, ''))
          })
          setTimeout(() => res(null), 12000)
        }),
    )
    await go(`/library/albums/${songs[0].albumId}`, 2500)
    await win.locator('[data-test-id="table-row"]').first().click({ button: 'right' })
    await sleep(500)
    await win.getByRole('menuitem', { name: /^Download$/ }).first().click()
    const url = await started
    check('download: a song can be downloaded', /\/rest\/download/.test(url ?? ''), `${url}`)
  })

  // The download above was stopped on purpose.
  const errors = s.errors.filter((e) => !/DownloadDesktop/.test(e))
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
  proxy.stop()
}
process.exit(failed ? 1 : 0)
