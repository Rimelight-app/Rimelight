// Lyrics added or changed on the server show up without Clear Caches (0.6.8),
// in the real app against the rig's Navidrome:
//   1. a rig song with no lyrics → play → "No lyrics found";
//   2. add a synced lyrics tag to the rig copy → rescan → play again → shown;
//   3. change the lyrics text → rescan → play again → the new text replaces
//      the old one (cached copy first, then the server's);
//   4. stop the server → reload the window → the cached lyrics are still
//      shown, and the cache entry is unchanged;
//   5. a cached empty entry like 0.6.7 wrote is ignored;
//   6. a studio and a live version with one name each show their own lyrics,
//      also right after the other, and the copies of 0.8.2 find their songs.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-lyrics-refresh.mjs [shots dir]
// Only touches its own folder in the rig's music folder (Rig Lyrics Later).
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, repo, sleep } from './perf/lib.mjs'

const shots = process.argv[2] || path.join(RIG, 'shots', 'lyrics-refresh')
fs.mkdirSync(shots, { recursive: true })
const music = path.join(RIG, 'music')
const dir = path.join(music, 'Rig Lyrics Later', 'Later Lyrics')
const file = path.join(dir, '01 - Lyrics Arrive.flac')

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

// ---- the rig copy ----
function tagLyrics(text, to = file, title = 'Lyrics Arrive', track = 1) {
  // text null: no lyrics tag at all.
  execFileSync('python3', [
    '-c',
    `import sys
from mutagen.flac import FLAC
f = FLAC(sys.argv[1])
for k in ('lyrics', 'unsyncedlyrics'):
    if k in f: del f[k]
f['title'] = sys.argv[3]
f['artist'] = 'Rig Lyrics'
f['albumartist'] = 'Rig Lyrics'
f['album'] = 'Later Lyrics'
f['tracknumber'] = sys.argv[4]
if sys.argv[2] != '-':
    f['lyrics'] = sys.argv[2]
f.save()`,
    to,
    text ?? '-',
    title,
    String(track),
  ])
  // Navidrome's quick scan looks at folder times.
  const now = new Date()
  fs.utimesSync(to, now, now)
  fs.utimesSync(dir, now, now)
}
async function rescan() {
  await api('startScan', { fullScan: 'true' })
  for (let i = 0; i < 120; i++) {
    await sleep(500)
    const r = await api('getScanStatus')
    if (!r.scanStatus.scanning) break
  }
  await sleep(500)
}
const LRC1 = '[00:00.50]Lyrics arrived later\n[00:03.00]Second line of the first text'
const LRC2 = '[00:00.50]The words were fixed\n[00:03.00]Second line of the new text'

fs.mkdirSync(dir, { recursive: true })
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=30', '-ac', '2', '-ar', '44100', file])
tagLyrics(null)
// One name, two recordings.
for (const [track, name, seconds] of [[2, 'Studio', 20], [3, 'Live', 26]]) {
  const to = path.join(dir, `0${track} - ${name}.flac`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${200 * track}:duration=${seconds}`, '-ac', '2', '-ar', '44100', to])
  tagLyrics(`[00:00.50]${name} words\n[00:03.00]${name} second line`, to, 'Same Name', track)
}
await rescan()
const findSong = async (title) => {
  const r = await api('search3', { query: title, songCount: 10, albumCount: 0, artistCount: 0 })
  return (r.searchResult3.song ?? []).find((s) => s.title === title)
}
const target = await findSong('Lyrics Arrive')
const other = await findSong('Afterglow')
if (!target || !other) {
  console.log('FAIL  rig songs not found', !!target, !!other)
  process.exit(1)
}

// ---- the app ----
const userData = path.join(RIG, 'userdata-lyrics-refresh')
const s = await launch({ userData, fresh: true })
const { win } = s
await sleep(1500)

// The right-hand panel's content (below its Lyrics / Queue tabs).
const panel = win.locator('aside:has([data-testid="side-panel-lyrics"]) > div:nth-child(2)')
async function playSong(song) {
  await win.evaluate((x) => {
    window.__cp.player.getState().actions.setSongList([x], 0)
  }, song)
  await sleep(600)
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
}
async function openLyrics() {
  if (!(await win.evaluate(() => window.__cp.player.getState().playerState.lyricsState)))
    await win.locator('[data-testid="player-lyrics-button"]').click()
  await sleep(800)
}
const panelText = async () => (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
async function waitText(re, ms = 6000) {
  let v = ''
  for (let i = 0; i < ms / 200; i++) {
    v = await panelText()
    if (re.test(v)) return v
    await sleep(200)
  }
  throw new Error(`panel shows "${v.slice(0, 160)}"`)
}
// The app's lyrics cache (idb-keyval's default store).
const idb = (op, key, value) =>
  win.evaluate(
    ([op, key, value]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('keyval-store')
        open.onupgradeneeded = () => open.result.createObjectStore('keyval')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('keyval', op === 'get' || op === 'keys' ? 'readonly' : 'readwrite')
          const st = tx.objectStore('keyval')
          const req = op === 'get' ? st.get(key) : op === 'keys' ? st.getAllKeys() : op === 'del' ? st.delete(key) : st.put(value, key)
          req.onsuccess = () => resolve(req.result ?? null)
          req.onerror = () => reject(req.error)
        }
      }),
    [op, key, value],
  )
const lyricKeys = async () => (await idb('keys')).filter((k) => String(k).startsWith('lyrics:'))

await t('1. a song with no lyrics: "No lyrics found", nothing cached', async () => {
  await playSong(target)
  await openLyrics()
  await waitText(/No lyrics found/)
  await win.screenshot({ path: path.join(shots, '1-no-lyrics.png') })
  const k = (await lyricKeys()).filter((x) => x.includes('Lyrics Arrive'))
  assert(k.length === 0, `cached: ${k.join(', ')}`)
})

await t('2. synced lyrics added on the server → shown on the next play, no cache clearing', async () => {
  tagLyrics(LRC1)
  await rescan()
  await playSong(other)
  await sleep(800)
  await playSong(target)
  await waitText(/Lyrics arrived later/)
  await win.screenshot({ path: path.join(shots, '2-lyrics-added.png') })
  const k = (await lyricKeys()).filter((x) => x.includes('Lyrics Arrive'))
  assert(k.length === 1 && k[0].startsWith(`lyrics:v4:${target.id}:`), `keys ${k.join(', ')}`)
})

await t('3. lyrics text changed on the server → the new text replaces the old', async () => {
  tagLyrics(LRC2)
  await rescan()
  await playSong(other)
  await sleep(800)
  await playSong(target)
  await waitText(/The words were fixed/)
  await win.screenshot({ path: path.join(shots, '3-lyrics-changed.png') })
  const k = (await lyricKeys()).find((x) => x.includes('Lyrics Arrive'))
  const v = await idb('get', k)
  assert(/The words were fixed/.test(v.value) && !/arrived later/.test(v.value), JSON.stringify(v).slice(0, 200))
})

let keyBefore = null
let valueBefore = null
let errorsBeforeDown = 0
await t('4. server stopped: the cached lyrics are still shown after a reload, nothing cleared', async () => {
  keyBefore = (await lyricKeys()).find((x) => x.includes('Lyrics Arrive'))
  valueBefore = await idb('get', keyBefore)
  errorsBeforeDown = s.errors.length
  execSync('pkill -x navidrome || true', { stdio: 'ignore' })
  await sleep(1000)
  await win.reload()
  await sleep(4000)
  await openLyrics()
  await waitText(/The words were fixed/)
  await sleep(3000) // the background check fails meanwhile
  await waitText(/The words were fixed/, 400)
  await win.screenshot({ path: path.join(shots, '4-server-down.png') })
  const after = await idb('get', keyBefore)
  assert(JSON.stringify(after) === JSON.stringify(valueBefore), `changed: ${JSON.stringify(after).slice(0, 200)}`)
})
execSync(path.join(repo, 'tools/dev-rig/navidrome.sh'), { stdio: 'ignore' })
await sleep(1000)
const errorsWhileDown = [errorsBeforeDown, s.errors.length]

await t('5. a cached empty entry like 0.6.7 wrote is ignored', async () => {
  // Afterglow has lyrics (.lrc on the rig). Poison its key the way 0.6.7 did
  // ({ value: "" }), then play it.
  const v3 = `lyrics:v4:${other.id}:${other.duration}:${other.artist}:${other.title}:synced:internal`
  for (const k of await lyricKeys()) if (k.includes(':Afterglow:')) await idb('del', k)
  await idb('put', v3, { value: '' })
  // A reload forgets what this run already showed (the in-memory queries).
  await win.reload()
  await sleep(4000)
  await playSong(other)
  await openLyrics()
  // Afterglow's .lrc on the rig (make_library.py).
  const lrc = fs.readFileSync(path.join(music, other.path.replace(/\.[^.]+$/, '.lrc')), 'utf8')
  const firstLine = lrc.split('\n').map((l) => l.replace(/^\[[^\]]*\]\s*/, '').trim()).find((l) => l && !/^\[/.test(l))
  const v = await waitText(new RegExp(firstLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert(!/No lyrics found/.test(v), `panel: ${v.slice(0, 120)}`)
  await win.screenshot({ path: path.join(shots, '5-old-empty-entry.png') })
  const stored = await idb('get', v3)
  assert(stored?.value?.trim(), `the entry is still empty: ${JSON.stringify(stored)}`)
})

await t('6. a studio and a live version with one name: each its own lyrics, never the other\'s first', async () => {
  const both = (await api('search3', { query: 'Same Name', songCount: 10, albumCount: 0, artistCount: 0 })).searchResult3.song.filter((x) => x.title === 'Same Name')
  const studio = both.find((x) => x.track === 2)
  const live = both.find((x) => x.track === 3)
  assert(both.length === 2 && studio && live, `${both.length} songs`)
  // Every text the panel has while they change.
  await win.evaluate(() => {
    window.__seen = []
    window.__watch = new MutationObserver(() => {
      const t = [...document.querySelectorAll('aside p.origin-left')].map((p) => p.textContent).join(' ')
      if (t && t !== window.__seen.at(-1)) window.__seen.push(t)
    })
    window.__watch.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  for (let round = 0; round < 2; round++)
    for (const [song, name] of [[studio, 'Studio'], [live, 'Live']]) {
      await win.evaluate(() => (window.__seen = []))
      await playSong(song)
      await waitText(new RegExp(`${name} words`))
      await sleep(1200)
      const wrong = await win.evaluate((n) => window.__seen.filter((t) => /words/.test(t) && !t.startsWith(n)), name)
      // The one before may stay until the new one is there, never come after it.
      const seen = await win.evaluate(() => window.__seen)
      const from = seen.findIndex((t) => t.startsWith(name))
      assert(from >= 0 && seen.slice(from).every((t) => t.startsWith(name)) && wrong.length <= 1, `${name}: ${JSON.stringify(seen)}`)
    }
  await win.evaluate(() => window.__watch.disconnect())
  await win.screenshot({ path: path.join(shots, '6-live.png') })
  const k = (await lyricKeys()).filter((x) => x.includes('Same Name'))
  assert(k.length === 2, k.join(', '))
})

await t("7. the copies of 0.8.2: the one song's is kept, of two with one name none is", async () => {
  for (const k of await lyricKeys()) await idb('del', k)
  await idb('del', 'lyrics-moved')
  const old = (name) => `lyrics:v3:${name}:synced:internal`
  const from = (value) => ({ value, lang: 'xxx', source: 'lrclib' })
  await idb('put', old('Rig Lyrics:Same Name'), from('[00:01.00] Whose are these?'))
  await idb('put', old('Rig Lyrics:Lyrics Arrive'), from('[00:01.00] From LRCLIB, kept'))
  await idb('put', old('Nobody:Not here'), from('[00:01.00] No song'))
  await win.reload()
  for (let i = 0; i < 40 && !(await idb('get', 'lyrics-moved')); i++) await sleep(500)
  const k = (await lyricKeys()).filter((x) => /Same Name|Lyrics Arrive|Not here/.test(x))
  assert(k.length === 1 && k[0] === `lyrics:v4:${target.id}:${target.duration}:Rig Lyrics:Lyrics Arrive:synced:internal`, k.join(', '))
  assert(/From LRCLIB, kept/.test((await idb('get', k[0])).value), 'another text')
  await playSong(other)
  await openLyrics()
})

await t('8. Settings → Content → Clear All takes the caches and nothing else', async () => {
  await idb('put', 'animated-artwork:rig', { value: 'x' })
  await idb('put', 'rig-something-else', 'stays')
  const before = await win.evaluate(() => {
    const p = window.__cp.player.getState()
    return JSON.stringify([p.songlist.currentList.length, p.playerState.volume, localStorage.length, window.__cp.app.getState().data.url])
  })
  assert((await lyricKeys()).length > 0, 'no lyrics in the cache to begin with')
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
  await win.locator('[role=dialog]').getByText('Content', { exact: true }).first().click()
  await win.locator('[role=dialog]').getByRole('button', { name: 'Clear All' }).click()
  await win.getByText('Caches cleared successfully.').first().waitFor({ timeout: 4000 })
  assert((await lyricKeys()).length === 0, `lyrics left: ${await lyricKeys()}`)
  assert((await idb('get', 'animated-artwork:rig')) === null, 'an artwork address is left')
  assert((await idb('get', 'rig-something-else')) === 'stays', 'something else is gone')
  const after = await win.evaluate(() => {
    const p = window.__cp.player.getState()
    return JSON.stringify([p.songlist.currentList.length, p.playerState.volume, localStorage.length, window.__cp.app.getState().data.url])
  })
  assert(after === before, `${before} → ${after}`)
  await idb('del', 'rig-something-else')
  await win.keyboard.press('Escape')
})

await t('no page errors (besides the failed requests while the server was down)', async () => {
  const [a, b] = errorsWhileDown
  const bad = [...s.errors.slice(0, a), ...s.errors.slice(b)]
  assert(bad.length === 0, bad.join(' | '))
})

await s.close()
// Leave the rig as it was.
fs.rmSync(path.join(music, 'Rig Lyrics Later'), { recursive: true, force: true })
await rescan()
console.log(`\n${passed} passed, ${failed} failed`)
