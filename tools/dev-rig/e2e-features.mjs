// The features of FEATURES.md that no other script touched (0.8.0): sound
// settings, sleep timer, similar songs at the end, playlists from creating to
// deleting, a queue saved as playlist, listens and the waiting list, other
// servers and addresses, shortcuts, downloads, the bitrate cap.
// Works on both libraries. Usage (from tools/dev-rig):
//   perf/xrun.sh node e2e-features.mjs      ONLY=<regex on the check's name>
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { api, launch, ND, RIG, sleep, startProxy } from './perf/lib.mjs'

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

  // "Already in this playlist" (0.8.2): asked from the copy on this computer,
  // and nothing goes in before the answer.
  await group('already there', async () => {
    const name = `Rig there ${Date.now() % 100000}`
    const { albumId } = songs[0]
    const album = (await api('getAlbum', { id: albumId })).album.song
    const { id } = (await api('createPlaylist', { name, songId: album[0].id })).playlist
    const held = async () => ((await api('getPlaylist', { id })).playlist.entry ?? []).map((x) => x.id)
    const box = win.getByTestId('already-there')
    const pill = () => win.getByTestId('message-pill').innerText({ timeout: 200 }).catch(() => '')
    const row = (n) => win.locator(`[data-test-id="table-row"][data-place="${n}"]`)
    const add = async (from, to = from, entry = name) => {
      await win.keyboard.press('Escape')
      await row(from).click({ position: { x: 500, y: 28 } })
      if (to !== from) await row(to).click({ position: { x: 500, y: 28 }, modifiers: ['Shift'] })
      await row(to).click({ button: 'right', position: { x: 500, y: 28 } })
      await sleep(300)
      await win.getByRole('menuitem', { name: 'Add to playlist' }).hover()
      await sleep(900)
      if (entry === name) await win.locator('[role=menu] input').last().fill(name)
      await win.getByRole('menuitem', { name: entry }).first().click()
      await sleep(700)
    }
    await go(`/library/albums/${albumId}`, 2500)
    // One that isn't there.
    await add(1)
    check('already there: a new song goes in without a question', !(await box.count()) && (await held()).join() === [0, 1].map((i) => album[i].id).join())
    check('already there: and a pill says so', (await pill()) === `Added to "${name}"`, await pill())
    // One that is.
    await add(1)
    check('already there: one song: asked', (await box.count()) && (await box.innerText()).includes(`"${album[1].title}" is already in "${name}".`), await box.innerText().catch(() => 'no window'))
    const buttons = async () => (await box.getByRole('button').allInnerTexts()).join(', ')
    check('already there: one song: Cancel and Add anyway', (await buttons()) === 'Cancel, Add anyway', await buttons())
    await box.getByRole('button', { name: 'Cancel' }).click()
    await sleep(600)
    check('already there: Cancel adds nothing', (await held()).length === 2 && !(await box.count()))
    await add(1)
    await win.keyboard.press('Escape')
    await sleep(600)
    check('already there: Escape, too', (await held()).length === 2 && !(await box.count()))
    await add(1)
    await box.getByRole('button', { name: 'Add anyway' }).click()
    check('already there: Add anyway adds it once more', await until(async () => (await held()).join() === [0, 1, 1].map((i) => album[i].id).join()))
    if (album.length > 3) {
      await add(0, 3)
      check('already there: some of several', (await box.innerText()).includes(`2 of 4 songs are already in "${name}".`) && (await buttons()) === 'Cancel, Add all, Add the other 2', `${await box.innerText()} | ${await buttons()}`)
      await box.getByRole('button', { name: 'Add the other 2' }).click()
      check('already there: only the others go in', await until(async () => (await held()).join() === [0, 1, 1, 2, 3].map((i) => album[i].id).join()))
      await sleep(600)
      await add(0, 3)
      check('already there: all of them', (await box.innerText()).includes(`All 4 songs are already in "${name}".`) && (await buttons()) === 'Cancel, Add all', `${await box.innerText()} | ${await buttons()}`)
      await box.getByRole('button', { name: 'Add all' }).click()
      check('already there: Add all adds them all', await until(async () => (await held()).length === 9))
    }
    // It asks nobody but the copy on this computer.
    await sleep(500)
    await proxy.resetLog()
    await add(1)
    const { requests } = await proxy.log()
    check('already there: the question needs no request of its own', (await box.count()) && !requests.getPlaylist && !requests.updatePlaylist, JSON.stringify(requests))
    // The server is away when it is answered: said, and nothing is added.
    const before = (await held()).length
    await proxy.setRules(['updatePlaylist:drop'])
    await box.getByRole('button', { name: 'Add anyway' }).click()
    await sleep(900)
    check('already there: no answer: it says so', /doesn't answer/.test(await pill()), await pill())
    await proxy.clear()
    check('already there: no answer: nothing is added', (await held()).length === before)
    // A new playlist: nothing to ask.
    await add(2, 2, 'New playlist')
    check('already there: a new playlist: no question, and a pill', !(await box.count()) && (await until(async () => (await pill()) === `Added to "${album[2].title}"`, 3000)), await pill())
    for (const p of (await api('getPlaylists')).playlists.playlist.filter((p) => p.id === id || p.name === album[2].title)) await api('deletePlaylist', { id: p.id })
  })

  await group('queue', async () => {
    const name = `Rig queue ${Date.now() % 100000}`
    await act('setSongList', songs, 0)
    if (!(await win.locator('button[aria-label="Save queue as playlist"], button[aria-label="Save as playlist"]').count()))
      await win.evaluate(() => window.__cp.player.getState().actions.showPanel('queue'))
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

    // ---- the four of 0.8.2
    await win.evaluate(() => document.activeElement?.blur())
    const liked = () => player((p) => typeof p.songlist.currentSong.starred === 'string')
    const panel = () => player((p) => (p.playerState.mainDrawerState ? (p.playerState.queueState ? 'queue' : 'lyrics') : null))
    const volume = () => player((p) => p.playerState.volume ?? null).then((v) => v ?? win.evaluate(() => window.__cp.player.getState().playerState.volume))
    const icon = () => win.getByTestId('player-like-button').getAttribute('aria-pressed')
    const before = await liked()
    await win.keyboard.press('Control+d')
    check('shortcuts: Ctrl+D likes the song that plays', (await until(async () => (await liked()) !== before)) && (await icon()) === String(!before))
    await win.keyboard.press('Control+d')
    check('shortcuts: Ctrl+D again takes it back', await until(async () => (await liked()) === before))
    // Held down it counts once.
    await proxy.resetLog()
    await win.keyboard.down('Control')
    for (let i = 0; i < 5; i++) await win.keyboard.down('d')
    await win.keyboard.up('d')
    await win.keyboard.up('Control')
    await sleep(900)
    const { requests } = await proxy.log()
    check('shortcuts: Ctrl+D held down counts once', (requests.star ?? 0) + (requests.unstar ?? 0) === 1 && (await liked()) !== before, JSON.stringify(requests))
    await win.keyboard.press('Control+d')
    await until(async () => (await liked()) === before)
    // A group before this one may have left it open.
    await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
    await sleep(600)
    await win.keyboard.press('Control+j')
    await sleep(600)
    check('shortcuts: Ctrl+J opens the Queue', (await panel()) === 'queue', await panel())
    await win.keyboard.press('Control+l')
    await sleep(600)
    check('shortcuts: Ctrl+L goes to the Lyrics', (await panel()) === 'lyrics', await panel())
    await win.keyboard.press('Control+l')
    await sleep(600)
    check('shortcuts: Ctrl+L again closes them', (await panel()) === null, await panel())
    const loud = await volume()
    await act('setVolume', 37)
    await win.keyboard.press('Control+Shift+m')
    await sleep(400)
    check('shortcuts: Ctrl+Shift+M mutes, and opens no mini player', (await volume()) === 0 && (await player(() => document.querySelector('[data-testid=player-mini-button]').getAttribute('aria-pressed'))) === 'false', await volume())
    // Undone by the button in the fullscreen player: one memory for all.
    await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(true))
    await sleep(1300)
    await win.locator('[role=dialog]').getByRole('button', { name: 'Unmute' }).click()
    await sleep(300)
    check('shortcuts: the button in the fullscreen player goes back to the same volume', (await volume()) === 37, await volume())
    const shows = () => win.evaluate(() => (document.querySelector('[role=dialog] [role=list]') ? 'queue' : document.querySelector('[data-testid=fs-queue-toggle]').previousElementSibling.getAttribute('aria-pressed') === 'true' ? 'lyrics' : 'nothing'))
    await win.keyboard.press('Control+j')
    await sleep(500)
    check('shortcuts: Ctrl+J in the fullscreen player shows its Queue', (await shows()) === 'queue' && (await panel()) === null, await shows())
    await win.keyboard.press('Control+l')
    await sleep(500)
    check('shortcuts: Ctrl+L there its Lyrics', (await shows()) === 'lyrics' && (await panel()) === null, await shows())
    await win.keyboard.press('Escape')
    await sleep(1000)
    await act('setVolume', loud)
    // Not while typing, and not under a dialog.
    await go('/library/genres', 1800)
    await win.getByTestId('table-search').locator('input').click()
    for (const k of ['Control+d', 'Control+j', 'Control+l', 'Control+Shift+m']) await win.keyboard.press(k)
    await sleep(700)
    check('shortcuts: while typing none of the four does anything', (await liked()) === before && (await panel()) === null && (await volume()) === loud, `${await panel()}, ${await volume()}`)
    await win.evaluate(() => document.activeElement?.blur())
    await win.keyboard.press('Control+/')
    await sleep(700)
    await win.screenshot({ path: path.join(RIG, 'shortcuts.png') })
    const listed = await win.locator('[role=dialog]').innerText()
    check('shortcuts: the list names all of them', ['Search', 'Select all', 'Select nothing', 'Log out', 'Like', 'Mute', 'Remove from queue'].every((x) => listed.includes(x)), listed.replace(/\n+/g, ' ').slice(0, 400))
    await win.keyboard.press('Control+j')
    await sleep(500)
    check('shortcuts: nothing opens under a dialog', (await panel()) === null)
    await win.keyboard.press('Escape')
    await sleep(400)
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

  await group('playlists, twice', async () => {
    const name = `Once ${Date.now() % 100000}`
    await go('/library/playlists', 2500)
    await proxy.setRules(['createPlaylist:delay=900'])
    await win.locator('#main-scroll-area button').filter({ has: win.locator('svg.lucide-plus') }).first().click()
    await win.locator('[role=dialog] input[name=name]').fill(name)
    for (let i = 0; i < 3; i++) {
      await win.keyboard.press('Enter')
      await sleep(150)
    }
    await sleep(3500)
    await proxy.clear()
    const made = (await api('getPlaylists')).playlists.playlist.filter((p) => p.name === name)
    check('playlists: Enter three times makes one', made.length === 1, `${made.length}`)
    for (const p of made) await api('deletePlaylist', { id: p.id })
  })

  await group('playlists, very long', async () => {
    // The way through this proxy ends at 16 kB of address, like through many.
    const ids = Array.from({ length: 700 }, (_, i) => songs[i % songs.length].id)
    const made = await win.evaluate(async (ids) => {
      const p = await window.__cp.playlists.create('Very long', ids.slice(0, 650)).catch((e) => ({ error: String(e) }))
      if (p.id) await window.__cp.playlists.update({ playlistId: p.id, songIdToAdd: ids.slice(650), comment: 'a & b = c' }).catch((e) => (p.error = String(e)))
      return { id: p.id, error: p.error }
    }, ids)
    const there = made.id ? (await api('getPlaylist', { id: made.id })).playlist : null
    check('playlists: 650 songs at once, then 50 more', there?.songCount === 700 && there.comment === 'a & b = c' && there.entry.every((x, i) => x.id === ids[i]), made.error?.replace(/\?.*?(: |$)/, ' … ').slice(0, 120) ?? `${there?.songCount} songs`)
    if (made.id) await api('deletePlaylist', { id: made.id })
  })

  await group('download, saved', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-downloads-'))
    await app.evaluate(({ app }, dir) => app.setPath('downloads', dir), dir)
    const album = (await api('getAlbum', { id: songs[0].albumId })).album
    await go(`/library/albums/${album.id}`, 2500)
    const toasts = () => win.evaluate(() => [...document.querySelectorAll('.Toastify .cp-toast')].map((e) => e.innerText.trim()))
    const download = async (row) => {
      await win.locator('[data-test-id="table-row"]').nth(row).click({ button: 'right' })
      await sleep(400)
      await win.getByRole('menuitem', { name: /^Download$/ }).first().click()
    }
    /** The files, by size and content: the names are the server's. */
    const saved = () => fs.readdirSync(dir).filter((f) => !/crdownload|\.tmp$/.test(f)).map((f) => crypto.createHash('md5').update(fs.readFileSync(path.join(dir, f))).digest('hex')).sort()
    const original = async (song) => {
      const q = new URLSearchParams({ u: 'admin', p: 'test1234', v: '1.16.1', c: 'rig', id: song.id })
      return crypto.createHash('md5').update(Buffer.from(await (await fetch(`${ND}/rest/download?${q}`)).arrayBuffer())).digest('hex')
    }
    await download(0)
    check('download: the app says when it is there', await until(async () => (await toasts()).some((x) => /has been downloaded/.test(x)), 10000), (await toasts()).join(' | '))
    // Until 0.8.1 the message's X had none.
    const unnamed = await win.evaluate(() => [...document.querySelectorAll('.Toastify button')].filter((b) => !b.getAttribute('aria-label')).length)
    check("a message's buttons have names", unnamed === 0 && (await win.locator('.Toastify button').count()) > 0, unnamed)
    check('download: the file is the original', JSON.stringify(saved()) === JSON.stringify([await original(album.song[0])]), `${fs.readdirSync(dir)}`)
    // Two at once: one message, and only when both are there.
    await proxy.setRules([`download:id=${album.song[1].id}:delay=2500`])
    await download(1)
    await sleep(300)
    await download(2)
    await sleep(1200)
    const during = await toasts()
    check('download: one of two still on its way: not "downloaded" yet', during.length === 1 && /started/.test(during[0]), during.join(' | '))
    check('download: then it says so', await until(async () => (await toasts()).some((x) => /has been downloaded/.test(x)), 10000), (await toasts()).join(' | '))
    check('download: all three files are the originals', JSON.stringify(saved()) === JSON.stringify((await Promise.all([0, 1, 2].map((i) => original(album.song[i])))).sort()), `${fs.readdirSync(dir)}`)
    for (const [what, rule] of [['the server is away', 'download:drop'], ['the server has an error', 'download:500'], ['the server says "not found"', 'download:error70']]) {
      await sleep(5500) // the last message has gone
      await proxy.setRules([rule])
      await proxy.resetLog()
      await download(0)
      check(`download, ${what}: it says so`, await until(async () => (await toasts()).some((x) => /error downloading/.test(x)), 8000), (await toasts()).join(' | '))
      await sleep(1000)
      // The package it uses goes on for ever by itself: 360 requests a second.
      check('download: and it stops asking', (await asked('download')) <= 8, `${await asked('download')} requests`)
      await proxy.clear()
    }
    check('download: nothing is left of those', fs.readdirSync(dir).length === 3, `${fs.readdirSync(dir)}`)
    fs.rmSync(dir, { recursive: true, force: true })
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
