// Settings backup (0.6.7): every case of tools/dev-rig/settings-backup-cases.json
// (shared with Rimelight for Android, which has the same file) that applies to
// the desktop, against the pure module src/service/settings-backup.ts; plus
// the never-in-the-file scan, every allowed value round trip, the live covers
// switch, and the lists the module keeps in step with the app.
// Usage: node tools/dev-rig/settings-backup-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const b = await import(pathToFileURL(path.join(root, 'src/service/settings-backup.ts')).href)
const doc = JSON.parse(fs.readFileSync(path.join(here, 'settings-backup-cases.json'), 'utf8'))

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 6).join(' ')}`)
    process.exitCode = 1
  }
}

// ---- the desktop's state from file keys (a test-side mapping) ----
const backdrop = { vivid: 'vivid', balanced: 'normal', dim: 'dim', off: 'off' }
function snapshotOf(keys) {
  const a = keys['shared.liveCovers.albumPage']
  const p = keys['shared.liveCovers.nowPlayingBar']
  const f = keys['shared.liveCovers.fullPlayer']
  const on = a || p || f
  const desktop = {}
  for (const [k, v] of Object.entries(keys)) if (k.startsWith('desktop.') && v !== null) desktop[k] = structuredClone(v)
  return {
    maxBitRate: String(keys['shared.streaming.wifiMaxBitRate']),
    streamFormat: keys['shared.streaming.format'],
    backdrop: backdrop[keys['shared.appearance.backdrop']],
    autoDj: keys['shared.playback.similarMusic'],
    syncQueue: keys['shared.playback.continueOnOtherDevices'],
    scrobble: keys['shared.scrobbling.enabled'],
    artwork: on ? { enabled: true, album: a, playerBar: p, fullscreen: f } : { enabled: false, album: true, playerBar: true, fullscreen: true },
    desktop,
  }
}
function flatten(o, prefix = '', out = {}) {
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    for (const [k, v] of Object.entries(o)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  } else out[prefix] = o
  return out
}
function inputBytes(c) {
  if ('inputText' in c) return new TextEncoder().encode(c.inputText)
  if (!c.padTo) return new TextEncoder().encode(JSON.stringify(c.input))
  const empty = new TextEncoder().encode(JSON.stringify({ ...c.input, padding: '' })).length
  const padded = new TextEncoder().encode(JSON.stringify({ ...c.input, padding: ' '.repeat(c.padTo - empty) }))
  assert.equal(padded.length, c.padTo)
  return padded
}

// Keys the desktop reads (the 'keys' table: desktop not null).
const readable = doc.keys.filter((k) => k.desktop !== null).map((k) => k.key)
const reads = (k) => readable.some((r) => r === k || r.startsWith(`${k}.`))
const appliesToDesktop = (c) => !c.appliesTo || c.appliesTo.includes('desktop')
const caps = { lrclibAvailable: true }

// ---- the cases ----
const cases = doc.cases.filter(appliesToDesktop)
t(`the cases file: ${doc.cases.length} cases, ${cases.length} for the desktop`, () => {
  assert.ok(doc.cases.length >= 40)
  assert.equal(doc.formatVersion, b.VERSION)
})
for (const c of cases) {
  t(c.name, () => {
    if (c.export) {
      const e = c.export
      const text = b.exportBackup(snapshotOf(e.state), e.server, { version: e.appVersion, platform: e.platform ?? 'windows' }, e.now)
      const file = JSON.parse(text)
      if (c.expectFile) assert.deepEqual(file, c.expectFile)
      const flat = flatten(file)
      for (const [k, v] of Object.entries(c.expectKeys ?? {})) assert.deepEqual(flat[k], v, k)
      for (const k of c.expectAbsent ?? []) assert.ok(!Object.keys(flat).some((x) => x === k || x.startsWith(`${k}.`)), `${k} present`)
      assert.equal(file.android, undefined, 'an export never has an "android" section')
      return
    }
    const cur = { ...doc.defaults, ...(c.current ?? {}) }
    const r = b.parseBackup(inputBytes(c), snapshotOf(cur), c.device?.signedIn ?? true, caps)
    if (c.expect.error) {
      assert.equal(r.ok, false, 'expected an error')
      assert.equal(r.kind, c.expect.error)
      assert.equal(r.message, c.expect.message)
      return
    }
    assert.equal(r.ok, true, r.message)
    const got = b.fileValues(r.restore.next)
    for (const [k, v] of Object.entries(c.expect.values)) {
      if (!reads(k) || k.startsWith('shared.server')) continue
      assert.deepEqual(got[k], v, `value of ${k}`)
    }
    assert.deepEqual(
      r.restore.changes.map((x) => x.key).sort(),
      c.expect.changed.filter(reads).sort(),
      'changed',
    )
    assert.deepEqual([...r.restore.skipped].sort(), c.expect.skipped.filter(reads).sort(), 'skipped')
    assert.deepEqual(r.restore.prefill, c.expect.prefill ?? null, 'prefill')
    if (c.expect.preview) assert.equal(b.question(r.restore), c.expect.preview)
  })
}

// ---- never in the file ----
const never = doc.neverInFile
t('every desktop key passes the neverInFile scan', () => {
  for (const { key } of b.DESKTOP_KEYS) {
    for (const w of never.keysContaining) assert.ok(!key.toLowerCase().includes(w), `${key} has ${w}`)
  }
  assert.deepEqual(b.NEVER_IN_KEYS, never.keysContaining)
})
const everyKey = {
  ...doc.defaults,
  'desktop.podcasts.serviceUrl': 'https://podcasts.example.org',
}
const secretServer = { url: 'https://admin:test1234@nd.example.org/rest?u=admin&t=abc123&s=def456&p=enc:1234', username: 'admin' }
const exported = b.exportBackup(snapshotOf(everyKey), secretServer, { version: '0.6.7', platform: 'linux' }, '2026-12-07T10:00:00Z')
t('an export (signed in) has no forbidden key or value, no password or token', () => {
  const flat = flatten(JSON.parse(exported))
  for (const [k, v] of Object.entries(flat)) {
    for (const w of never.keysContaining) assert.ok(!k.toLowerCase().includes(w), `key ${k}`)
    if (typeof v === 'string') for (const w of never.valuesContaining) assert.ok(!v.includes(w), `value of ${k}: ${v}`)
  }
  for (const s of ['test1234', 'abc123', 'def456', 'enc:1234']) assert.ok(!exported.includes(s), s)
  assert.equal(flat['shared.server.url'], 'https://nd.example.org/rest')
  assert.equal(flat['shared.server.username'], 'admin')
})
t('an export writes every desktop key', () => {
  const flat = flatten(JSON.parse(exported))
  for (const { key } of b.DESKTOP_KEYS) assert.ok(key in flat || (key === 'desktop.equalizer.gains' && Array.isArray(JSON.parse(exported).desktop.equalizer.gains)), key)
})

// ---- every allowed value survives export → parse ----
function samples(rule) {
  switch (rule.t) {
    case 'bool':
      return [true, false]
    case 'choice':
    case 'numberIn':
      return [...rule.values]
    case 'range':
      return [rule.min, rule.max, Math.round((rule.min + Math.floor((rule.max - rule.min) / rule.step / 2) * rule.step) * 1000) / 1000]
    case 'list':
      return [new Array(rule.n).fill(rule.min), Array.from({ length: rule.n }, (_, i) => rule.min + i * rule.step)]
    case 'url':
      return ['https://a.example.org', 'http://192.168.1.20:8080/x']
  }
}
t('round trip: every allowed value of every desktop key, no change, nothing skipped', () => {
  for (const { key, rule } of b.DESKTOP_KEYS) {
    for (const v of samples(rule)) {
      const s = snapshotOf({ ...everyKey, [key]: v })
      const text = b.exportBackup(s, null, { version: '0.6.7', platform: 'windows' }, '2026-12-07T10:00:00Z')
      const r = b.parseBackup(text, snapshotOf(doc.defaults), true, caps)
      assert.ok(r.ok)
      assert.deepEqual(r.restore.skipped, [], `${key}=${JSON.stringify(v)}`)
      assert.deepEqual(b.fileValues(r.restore.next)[key], v, `${key}=${JSON.stringify(v)}`)
      const again = b.parseBackup(text, r.restore.next, true, caps)
      assert.deepEqual(again.restore.changes, [], `${key}: a second restore changes nothing`)
    }
  }
})
t('round trip: every bitrate, format and background', () => {
  for (const rate of b.BITRATES)
    for (const f of ['opus', 'mp3', 'aac'])
      for (const bd of ['vivid', 'balanced', 'dim', 'off']) {
        const st = { ...doc.defaults, 'shared.streaming.wifiMaxBitRate': rate, 'shared.streaming.format': f, 'shared.appearance.backdrop': bd }
        const text = b.exportBackup(snapshotOf(st), null, { version: '0.6.7', platform: 'windows' }, '2026-12-07T10:00:00Z')
        const r = b.parseBackup(text, snapshotOf(doc.defaults), true, caps)
        assert.equal(b.fileValues(r.restore.next)['shared.appearance.backdrop'], bd)
        assert.equal(r.restore.next.maxBitRate, String(rate))
      }
})

// ---- live covers: the desktop's one switch and three screens ----
const live = (a, p, f) => JSON.stringify({ format: 'rimelight-settings', version: 1, shared: { liveCovers: { albumPage: a, nowPlayingBar: p, fullPlayer: f } } })
const art = (enabled, album, playerBar, fullscreen) => ({ ...snapshotOf(doc.defaults), artwork: { enabled, album, playerBar, fullscreen } })
t('live covers: all three on → switch on, screens on', () => {
  const r = b.parseBackup(live(true, true, true), art(false, false, true, false), true, caps)
  assert.deepEqual(r.restore.next.artwork, { enabled: true, album: true, playerBar: true, fullscreen: true })
})
t('live covers: one on → switch on, only that screen', () => {
  const r = b.parseBackup(live(false, true, false), art(true, true, true, true), true, caps)
  assert.deepEqual(r.restore.next.artwork, { enabled: true, album: false, playerBar: true, fullscreen: false })
})
t('live covers: all off → switch off, screens kept as they were', () => {
  const r = b.parseBackup(live(false, false, false), art(true, true, false, true), true, caps)
  assert.deepEqual(r.restore.next.artwork, { enabled: false, album: true, playerBar: false, fullscreen: true })
})
t('live covers: switch off is exported as three offs, and that round trip changes nothing', () => {
  const s = art(false, true, false, true)
  const text = b.exportBackup(s, null, { version: '0.6.7', platform: 'windows' }, '2026-12-07T10:00:00Z')
  assert.deepEqual(JSON.parse(text).shared.liveCovers, { albumPage: false, nowPlayingBar: false, fullPlayer: false })
  const r = b.parseBackup(text, s, true, caps)
  assert.deepEqual(r.restore.changes, [])
  assert.deepEqual(r.restore.next.artwork, s.artwork)
})
t('live covers: a partial file keeps the other screens as they show now', () => {
  const r = b.parseBackup(JSON.stringify({ format: 'rimelight-settings', version: 1, shared: { liveCovers: { albumPage: false } } }), art(true, true, true, false), true, caps)
  assert.deepEqual(r.restore.next.artwork, { enabled: true, album: false, playerBar: true, fullscreen: false })
})

// ---- other rules ----
t('LRCLIB switched off in this build: "enabled": true is skipped', () => {
  const f = JSON.stringify({ format: 'rimelight-settings', version: 1, desktop: { lrclib: { enabled: true } } })
  const r = b.parseBackup(f, snapshotOf(doc.defaults), true, { lrclibAvailable: false })
  assert.deepEqual(r.restore.skipped, ['desktop.lrclib.enabled'])
  assert.deepEqual(r.restore.changes, [])
})
t('a byte-order mark is ignored; bytes that are not UTF-8 are not a Rimelight file', () => {
  const ok = b.parseBackup(`﻿${live(true, true, true)}`, snapshotOf(doc.defaults), true, caps)
  assert.equal(ok.ok, true)
  const bad = new Uint8Array([...new TextEncoder().encode('{"format":"rimelight-settings","version":1,"x":"'), 0xff, 0xfe, 0x22, 0x7d])
  assert.equal(b.parseBackup(bad, snapshotOf(doc.defaults), true, caps).message, b.NOT_RIMELIGHT)
})
t('version 1.5 / true / null: not a Rimelight file', () => {
  for (const v of [1.5, true, null]) assert.equal(b.parseBackup(JSON.stringify({ format: 'rimelight-settings', version: v }), snapshotOf(doc.defaults), true, caps).kind, 'not-rimelight')
})
t('from.app / from.version shown only when short and plain', () => {
  const q = (from) => b.question(b.parseBackup(JSON.stringify({ format: 'rimelight-settings', version: 1, exportedAt: '2026-12-07T10:00:00Z', from }), snapshotOf(doc.defaults), true, caps).restore)
  assert.equal(q({ app: 'Rimelight', version: '0.6.7' }), 'Restore settings from Rimelight 0.6.7, 2026-12-07?')
  assert.equal(q({ app: '<script>', version: '1/2' }), 'Restore settings from 2026-12-07?')
  assert.equal(q({ app: 'x'.repeat(41), version: '1.0+git' }), 'Restore settings from 1.0+git, 2026-12-07?')
  assert.equal(b.question(b.parseBackup('{"format":"rimelight-settings","version":1}', snapshotOf(doc.defaults), true, caps).restore), 'Restore settings from this file?')
})
t('preview counts: none, one, many; skipped one, many', () => {
  const r = (n, s) => ({ changes: new Array(n).fill({}), skipped: new Array(s).fill('x') })
  assert.equal(b.summary(r(0, 0)), 'No settings will change.')
  assert.equal(b.summary(r(1, 0)), '1 setting will change.')
  assert.equal(b.summary(r(5, 0)), '5 settings will change.')
  assert.equal(b.skippedLine(r(0, 0)), null)
  assert.equal(b.skippedLine(r(0, 1)), "1 setting in the file couldn't be used.")
  assert.equal(b.skippedLine(r(0, 3)), "3 settings in the file couldn't be used.")
})
t('sign-in line and file name', () => {
  assert.equal(b.signInLine({ url: 'https://music.example.org', username: 'toni' }), 'Then sign in to music.example.org as toni: you type the password.')
  assert.equal(b.signInLine({ url: 'http://192.168.1.20:4533', username: '' }), 'Then sign in to 192.168.1.20:4533: you type the password.')
  assert.equal(b.fileName('2026-12-07'), 'Rimelight settings 2026-12-07.json')
})
t('user name over 200 characters: skipped, no pre-fill without an address', () => {
  const f = JSON.stringify({ format: 'rimelight-settings', version: 1, shared: { server: { url: 'https://a.example.org', username: 'x'.repeat(201) } } })
  const r = b.parseBackup(f, snapshotOf(doc.defaults), false, caps)
  assert.deepEqual(r.restore.skipped, ['shared.server.username'])
  assert.deepEqual(r.restore.prefill, { url: 'https://a.example.org', username: '' })
  const r2 = b.parseBackup(JSON.stringify({ format: 'rimelight-settings', version: 1, shared: { server: { username: 'toni' } } }), snapshotOf(doc.defaults), false, caps)
  assert.equal(r2.restore.prefill, null)
})

// ---- the Settings pages' address check (also used by restore) ----
const http = await import(pathToFileURL(path.join(root, 'src/utils/http-url.ts')).href)
t('address fields: http and https only (LRCLIB, live cover service, podcast service)', () => {
  for (const ok of ['https://lrclib.net', 'http://192.168.1.20:8080/x', 'https://[::1]:3000', 'HTTPS://Example.org/a?b=c'])
    assert.equal(http.isHttpUrl(ok), true, ok)
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.org', 'data:text/html,x', 'not a url', '', 'http//x', 'mailto:a@b.c', 42, null])
    assert.equal(http.isHttpUrl(bad), false, String(bad))
  const s = http.httpUrlSchema
  assert.equal(s.safeParse('javascript:alert(1)').error.issues[0].message, 'login.form.validations.protocol')
  assert.equal(s.safeParse('not a url').error.issues[0].message, 'login.form.validations.url')
  assert.equal(s.safeParse('https://lrclib.net').success, true)
  assert.equal(b.isSettingsUrl, http.isHttpUrl, 'restore uses the pages\' own check')
})
t('the three pages use the check and save only an address it accepts', () => {
  for (const f of ['privacy/services/lrclib.tsx', 'privacy/services/animated-covers.tsx', 'content/podcast.tsx']) {
    const src = fs.readFileSync(path.join(root, 'src/app/components/settings/pages', f), 'utf8')
    assert.ok(src.includes('httpUrlSchema'), `${f}: schema`)
    assert.ok(/!== undefined && isHttpUrl\(/.test(src), `${f}: saves only accepted addresses`)
  }
})

// ---- the module's lists match the app ----
t('LANGUAGES = the langCodes of src/i18n/languages.ts', () => {
  const src = fs.readFileSync(path.join(root, 'src/i18n/languages.ts'), 'utf8')
  assert.deepEqual([...b.LANGUAGES], [...src.matchAll(/langCode: '([^']+)'/g)].map((m) => m[1]))
})
t('EQ_PRESETS = the presets of src/store/audio-fx.store.ts and "custom"', () => {
  const src = fs.readFileSync(path.join(root, 'src/store/audio-fx.store.ts'), 'utf8')
  const block = src.slice(src.indexOf('EQ_PRESETS'), src.indexOf('}', src.indexOf('EQ_PRESETS')))
  assert.deepEqual([...b.EQ_PRESETS], [...[...block.matchAll(/^\s+(\w+): \[/gm)].map((m) => m[1]), 'custom'])
})
t('THEMES = the Theme values of src/types/themeContext.ts', () => {
  const src = fs.readFileSync(path.join(root, 'src/types/themeContext.ts'), 'utf8')
  const block = src.slice(src.indexOf('enum Theme'), src.indexOf('}', src.indexOf('enum Theme')))
  assert.deepEqual([...b.THEMES], [...block.matchAll(/= '([^']+)'/g)].map((m) => m[1]))
})
t('the cases file lists every desktop key, and nothing more', () => {
  assert.deepEqual(doc.keys.filter((k) => k.key.startsWith('desktop.')).map((k) => k.key), b.DESKTOP_KEYS.map((k) => k.key))
})
t('every key has a label for the preview (en.json)', () => {
  const en = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/locales/en.json'), 'utf8'))
  const labels = fs.readFileSync(path.join(root, 'src/app/components/settings/pages/content/backup-labels.ts'), 'utf8')
  const keys = [...labels.matchAll(/^\s+'((?:shared|desktop)\.[\w.]+)': \{\s*label: '([\w.]+)'/gm)]
  const map = Object.fromEntries(keys.map((m) => [m[1], m[2]]))
  const lookup = (p) => p.split('.').reduce((o, k) => o?.[k], en)
  for (const k of [...Object.keys(b.sharedValues(snapshotOf(doc.defaults))), ...b.DESKTOP_KEYS.map((x) => x.key)]) {
    assert.ok(map[k], `no label for ${k}`)
    assert.equal(typeof lookup(map[k]), 'string', `${k}: ${map[k]} not in en.json`)
  }
})

console.log(`\n${passed} passed, ${failed} failed`)
