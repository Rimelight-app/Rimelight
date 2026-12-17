// Settings backup (0.6.7) in the built app: change settings across pages,
// save (the save/open dialogs are answered through RIMELIGHT_BACKUP_PATH,
// read by the main process only with RIMELIGHT_E2E=1), check the file holds
// nothing secret, start from an empty profile, restore: everything back. An
// Android file changes the shared settings only; Cancel changes nothing; an
// invalid file, a renamed text file and a 300 KB file show "isn't a Rimelight
// settings file"; a newer version shows its message.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-settings-backup.mjs
import fs from 'node:fs'
import path from 'node:path'
import { launch, RIG, repo, sleep } from './perf/lib.mjs'

const dir = path.join(RIG, 'backup-e2e')
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
const userData = path.join(RIG, 'userdata-backup')
const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version
const cases = JSON.parse(fs.readFileSync(path.join(repo, 'tools/dev-rig/settings-backup-cases.json'), 'utf8'))

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const eq = (a, b, msg) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)

let s = await launch({ userData, fresh: true, env: { RIMELIGHT_BACKUP_PATH: path.join(dir, 'unset.json') } })
await watchToasts()

async function usePath(p) {
  await s.app.evaluate((_, x) => {
    process.env.RIMELIGHT_BACKUP_PATH = x
  }, p)
}
async function openContent() {
  await s.win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('content')
    st.setOpenDialog(true)
  })
  await sleep(900)
}
/** Records the text of every toast that appears (react-toastify, role="alert"). */
async function watchToasts() {
  await s.win.evaluate(() => {
    window.__toasts = []
    new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes) {
          if (!(n instanceof HTMLElement)) continue
          for (const a of [n, ...n.querySelectorAll('[role="alert"]')])
            if (a.getAttribute?.('role') === 'alert') window.__toasts.push(a.textContent)
        }
    }).observe(document.body, { childList: true, subtree: true })
  })
}
async function lastToast() {
  for (let i = 0; i < 20; i++) {
    await sleep(150)
    const all = await s.win.evaluate(() => window.__toasts)
    if (all.length) return all.at(-1)
  }
  return ''
}
async function dismissToasts() {
  await s.win.evaluate(() => {
    window.__toasts = []
  })
}
async function saveTo(p) {
  await usePath(p)
  await openContent()
  await dismissToasts()
  await s.win.locator('[data-testid="backup-save"]').click()
  const msg = await lastToast()
  assert(msg.includes('Settings saved'), `toast: ${msg}`)
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}
async function openFile(p) {
  await usePath(p)
  await openContent()
  await dismissToasts()
  await s.win.locator('[data-testid="backup-restore"]').click()
  await sleep(800)
}
const preview = { isVisible: () => s.win.locator('[data-testid="backup-preview"]').isVisible() }

// The settings this test changes, by hand-equivalent setters (store actions
// the Settings pages call), across six pages.
async function changeTen() {
  await s.win.evaluate(() => {
    const c = window.__cp
    c.settings.getState().set({ maxBitRate: '192', backdrop: 'vivid', autoDj: true, lyricsSize: 'l', startPage: '/stats', taskbarProgress: false })
    c.theme.getState().setTheme('liquid-glass')
    c.effects.getState().setReduceEffects(true)
    c.audioFx.getState().set({ eqEnabled: true })
    c.audioFx.getState().applyPreset('rock')
    c.app.getState().pages.setHideGenresSection(true)
    c.bitPerfect.getState().set({ placement: 'player' })
    c.player.getState().settings.privacy.lrclib.setEnabled(true)
  })
  await sleep(500)
}
const readTen = () =>
  s.win.evaluate(() => {
    const c = window.__cp
    const r = c.settings.getState()
    return {
      maxBitRate: r.maxBitRate,
      backdrop: r.backdrop,
      autoDj: r.autoDj,
      lyricsSize: r.lyricsSize,
      startPage: r.startPage,
      taskbarProgress: r.taskbarProgress,
      theme: c.theme.getState().theme,
      reduceEffects: c.effects.getState().reduceEffects,
      eq: [c.audioFx.getState().eqEnabled, c.audioFx.getState().eqPreset, c.audioFx.getState().eqGains],
      hideGenres: c.app.getState().pages.hideGenresSection,
      placement: c.bitPerfect.getState().placement,
      lrclib: c.player.getState().settings.privacy.lrclib.enabled,
    }
  })

// ---- save ----
await changeTen()
const wanted = await readTen()
// Things that must never reach the file.
const secrets = await s.win.evaluate(() => {
  const c = window.__cp
  const a = c.app.getState()
  a.podcasts.setCustomUser('podcast-user-x')
  a.podcasts.setCustomUrl('https://podcast-host.example.org')
  c.audioFx.getState().set({ outputDevice: 'deadbeef0123device', outputDeviceLabel: 'USB DAC Secretname' })
  c.bitPerfect.getState().set({ device: 'alsa/hw:CARD=SIMGOT,DEV=0', deviceName: 'SIMGOT EW200', devices: { 'alsa/hw:CARD=SIMGOT,DEV=0': { volumeMode: 'fixed' } } })
  const sc = JSON.parse(localStorage.getItem('clearplay_scrobble') ?? '{}')
  return { password: a.data.password, username: a.data.username, url: a.data.url, scrobble: sc }
})
await s.win.evaluate(() => {
  // A pending scrobble (as if the server was away).
  const st = JSON.parse(localStorage.getItem('clearplay_scrobble'))
  st.state.pending = [{ id: 'pending-song-id-777', at: Date.now(), submission: true }]
  localStorage.setItem('clearplay_scrobble', JSON.stringify(st))
})
const fileA = path.join(dir, 'Rimelight settings A.json')
let saved
await t('save: "Settings saved", a rimelight-settings v1 file from this desktop', async () => {
  saved = await saveTo(fileA)
  eq([saved.format, saved.version, saved.from.app, saved.from.version, saved.from.platform], ['rimelight-settings', 1, 'Rimelight', version, 'linux'], 'head')
  assert(!('android' in saved), 'android section written')
})
await t('the file: no password, token, salt, podcast account, device, pending scrobble', async () => {
  const text = fs.readFileSync(fileA, 'utf8')
  const flat = {}
  const walk = (o, p) => {
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) walk(v, p ? `${p}.${k}` : k)
    else flat[p] = o
  }
  walk(saved, '')
  for (const [k, v] of Object.entries(flat)) {
    for (const w of cases.neverInFile.keysContaining) assert(!k.toLowerCase().includes(w), `key ${k}`)
    if (typeof v === 'string') for (const w of cases.neverInFile.valuesContaining) assert(!v.includes(w), `value ${k}: ${v}`)
  }
  for (const x of [secrets.password, 'test1234', 'podcast-user-x', 'podcast-host', 'deadbeef', 'Secretname', 'SIMGOT', 'pending-song-id-777', 'volumeMode'])
    assert(!text.includes(x), `contains ${x}`)
  eq(saved.shared.server, { url: secrets.url, username: secrets.username }, 'server')
})
fs.copyFileSync(fileA, path.join(RIG, 'shots', 'settings-backup-sample.json'))

// ---- a fresh profile, restore ----
await s.close()
s = await launch({ userData, fresh: true, env: { RIMELIGHT_BACKUP_PATH: fileA } })
await watchToasts()
await t('a fresh profile has the defaults', async () => {
  const now = await readTen()
  assert(now.theme === 'glass' && now.maxBitRate === '0', JSON.stringify(now))
})
await t('restore: the preview first (question, count, the changes)', async () => {
  await openFile(fileA)
  assert(await preview.isVisible(), 'no preview')
  const q = await s.win.locator('[data-testid="backup-question"]').textContent()
  assert(q === `Restore settings from Rimelight ${version}, ${saved.exportedAt.slice(0, 10)}?`, q)
  const sum = await s.win.locator('[data-testid="backup-summary"]').textContent()
  const lines = await s.win.locator('[data-testid="backup-changes"] li').allTextContents()
  assert(sum === `${lines.length} settings will change.`, `${sum} / ${lines.length}`)
  for (const l of ['Maximum bitrate: Original → 192 kbps', 'Cover background: Normal → Vivid', 'Theme: Glass → Liquid Glass'])
    assert(lines.includes(l), `missing "${l}" in ${JSON.stringify(lines)}`)
  fs.writeFileSync(path.join(RIG, 'shots', 'settings-backup-preview.txt'), `${q}\n${sum}\n${lines.join('\n')}\n`)
  await s.win.screenshot({ path: path.join(RIG, 'shots', 'settings-backup-preview.png') })
})
await t('nothing is written before Restore', async () => {
  eq((await readTen()).theme, 'glass', 'theme')
})
await t('Restore: all the changed settings are back, "Settings restored"', async () => {
  await dismissToasts()
  await s.win.locator('[data-testid="backup-apply"]').click()
  const msg = await lastToast()
  assert(msg.includes('Settings restored'), msg)
  eq(await readTen(), wanted, 'settings')
})
await t('the restored settings survive a restart (persisted by the stores)', async () => {
  await s.close()
  s = await launch({ userData, env: { RIMELIGHT_BACKUP_PATH: fileA } })
  await watchToasts()
  eq(await readTen(), wanted, 'after restart')
})
await t('a second restore of the same file: "No settings will change."', async () => {
  await openFile(fileA)
  eq(await s.win.locator('[data-testid="backup-summary"]').textContent(), 'No settings will change.', 'summary')
  await s.win.locator('[data-testid="backup-cancel"]').click()
  await sleep(500)
})

// ---- Cancel ----
await t('Cancel changes nothing', async () => {
  const before = await saveTo(path.join(dir, 'before-cancel.json'))
  const other = structuredClone(before)
  other.shared.appearance.backdrop = 'off'
  other.desktop.appearance.theme = 'light'
  fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify(other))
  await openFile(path.join(dir, 'other.json'))
  assert(await preview.isVisible(), 'no preview')
  await s.win.locator('[data-testid="backup-cancel"]').click()
  await sleep(600)
  const after = await saveTo(path.join(dir, 'after-cancel.json'))
  delete before.exportedAt
  delete after.exportedAt
  eq(after, before, 'settings')
})

// ---- an Android file ----
await t('an Android file: "Rimelight for Android", only the shared settings change', async () => {
  const before = await saveTo(path.join(dir, 'before-android.json'))
  const android = structuredClone(cases.cases.find((c) => c.name.startsWith('import: Android file round trip')).input)
  android.shared.streaming.mobileMaxBitRate = 192
  delete android.shared.server
  fs.writeFileSync(path.join(dir, 'android.json'), JSON.stringify(android, null, 2))
  await openFile(path.join(dir, 'android.json'))
  const q = await s.win.locator('[data-testid="backup-question"]').textContent()
  assert(q === 'Restore settings from Rimelight for Android 1.6.5, 2026-12-07?', q)
  const lines = await s.win.locator('[data-testid="backup-changes"] li').allTextContents()
  fs.writeFileSync(path.join(RIG, 'shots', 'settings-backup-android-preview.txt'), `${q}\n${lines.join('\n')}\n`)
  await s.win.locator('[data-testid="backup-apply"]').click()
  await sleep(800)
  const after = await saveTo(path.join(dir, 'after-android.json'))
  fs.copyFileSync(path.join(dir, 'after-android.json'), path.join(RIG, 'shots', 'settings-backup-after-android.json'))
  eq(after.desktop, before.desktop, 'desktop section')
  eq(after.shared.streaming, { wifiMaxBitRate: 0, format: 'mp3' }, 'streaming (no mobile)')
  eq(after.shared.appearance, { backdrop: 'vivid' }, 'background')
  eq(after.shared.playback, { similarMusic: true, continueOnOtherDevices: true }, 'playback')
  eq(after.shared.scrobbling, { enabled: false }, 'scrobbling')
  eq(after.shared.liveCovers, { albumPage: true, nowPlayingBar: false, fullPlayer: true }, 'live covers')
  eq(after.shared.server, before.shared.server, 'server untouched')
})

// ---- files that aren't backups ----
async function refused(name, content, message) {
  const p = path.join(dir, name)
  fs.writeFileSync(p, content)
  await openFile(p)
  const msg = await lastToast()
  assert(msg.includes(message), `toast: ${msg}`)
  assert(!(await preview.isVisible()), 'preview shown')
}
const NOT = "This isn't a Rimelight settings file."
await t('a random .json file: "isn\'t a Rimelight settings file"', () => refused('random.json', '{"name":"x","items":[1,2]}', NOT))
await t('a renamed .txt file', () => refused('notes.json', 'shopping list\nmilk\n', NOT))
await t('a 300 KB file', () => refused('big.json', JSON.stringify({ format: 'rimelight-settings', version: 1, padding: ' '.repeat(300 * 1024) }), NOT))
await t('not UTF-8', () => refused('latin1.json', Buffer.from([0x7b, 0x22, 0xe9, 0x22, 0x7d]), NOT))
await t('a newer version', () =>
  refused('newer.json', JSON.stringify({ format: 'rimelight-settings', version: 2 }), 'This file was made by a newer Rimelight. Update the app to restore it.'))
await t('…and none of them changed anything', async () => {
  const now = await saveTo(path.join(dir, 'end.json'))
  const prev = JSON.parse(fs.readFileSync(path.join(dir, 'after-android.json'), 'utf8'))
  delete now.exportedAt
  delete prev.exportedAt
  eq(now, prev, 'settings')
})

await t('no page errors', async () => assert(s.errors.length === 0, s.errors.join(' | ')))
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
