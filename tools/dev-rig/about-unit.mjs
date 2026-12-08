// Settings → About (0.6.7): the licence line read from LICENSE.txt, the server
// and engine lines, and "Copy debug info" (src/service/about-rules.ts), which
// must never carry a user name, server address, host name, path or token.
// Usage: node tools/dev-rig/about-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const r = await import(pathToFileURL(path.join(root, 'src/service/about-rules.ts')).href)

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}

const licence = fs.readFileSync(path.join(root, 'LICENSE.txt'), 'utf8')
const mitBody = licence.split('\n').filter((l) => !/^copyright/i.test(l.trim())).join('\n')

// ---- licence ----
t("LICENSE.txt: the MIT text and its first Copyright line", () => {
  const copyright = licence.split('\n').map((l) => l.trim()).find((l) => l.startsWith('Copyright'))
  assert.equal(r.licenceSummary(licence), `MIT licence · ${copyright}`)
})
t('no Copyright line: the name only', () => assert.equal(r.licenceSummary(mitBody), 'MIT licence'))
t('a title line ("MIT License") names it', () =>
  assert.equal(r.licenceSummary('MIT License\n\nCopyright (c) 2026 Someone\n\nAnything'), 'MIT licence · Copyright (c) 2026 Someone'))
t('Windows line ends and a byte-order mark', () =>
  assert.equal(r.licenceSummary(`\uFEFF${licence.replace(/\n/g, '\r\n')}`), r.licenceSummary(licence)))
t('only the first Copyright line', () =>
  assert.equal(r.licenceSummary(`Copyright (c) 2026 A\nCopyright (c) 2027 B\n${mitBody}`), 'MIT licence · Copyright (c) 2026 A'))
t('a text it does not know: the copyright only', () =>
  assert.equal(r.licenceSummary('Copyright (c) 2026 A\nAll rights reserved.'), 'Copyright (c) 2026 A'))
t('nothing to show: null', () => assert.equal(r.licenceSummary('hello\nworld'), null))

// ---- server line ----
const ping = { status: 'ok', type: 'navidrome', serverVersion: '0.64.2 (10114574)', version: '1.16.1' }
t('server: type, version and API', () => assert.equal(r.serverLine(ping), 'Navidrome 0.64.2 (10114574) · API 1.16.1'))
t('server: no answer = null (Offline)', () => {
  assert.equal(r.serverLine(undefined), null)
  assert.equal(r.serverLine(null), null)
  assert.equal(r.serverLine({ status: 'failed' }), null)
})
t('server: no type = "Server"', () => assert.equal(r.serverLine({ status: 'ok', serverVersion: '1.0', version: '1.16.1' }), 'Server 1.0 · API 1.16.1'))

// ---- debug info ----
const versions = {
  electron: process.versions.electron ?? '45.5.0',
  chromium: process.versions.chrome ?? '144.0.7559.60',
  node: process.versions.node,
  os: { type: os.type(), arch: os.arch(), release: os.release() },
}
const mpv = { engine: 'mpv', mpvVersion: '0.40.0' }
const text = r.debugInfo({ appVersion: '0.6.7', versions, engine: mpv, server: ping })
const lines = text.split('\n')
t('debug: every line, in order', () => {
  assert.equal(lines.length, 5)
  assert.equal(lines[0], 'Rimelight 0.6.7')
  assert.equal(lines[1], `Electron ${versions.electron} · Chromium ${versions.chromium} · Node ${versions.node}`)
  assert.equal(lines[2], `OS: ${r.cleanToken(os.type())} ${os.arch()} ${r.cleanToken(os.release())}`)
  assert.equal(lines[3], 'Engine: bit-perfect (mpv 0.40.0)')
  assert.equal(lines[4], 'Server: Navidrome 0.64.2 (10114574) (API 1.16.1)')
})
t('debug: built-in engine', () =>
  assert.match(r.debugInfo({ appVersion: '0.6.7', versions, engine: { engine: 'builtin' }, server: ping }), /^Engine: built-in$/m))
t('debug: mpv version unknown', () =>
  assert.match(r.debugInfo({ appVersion: '0.6.7', versions, engine: { engine: 'mpv', mpvVersion: null }, server: ping }), /^Engine: bit-perfect \(mpv\)$/m))
t('debug: offline', () => {
  assert.match(r.debugInfo({ appVersion: '0.6.7', versions, engine: mpv, server: null }), /^Server: offline$/m)
  assert.match(r.debugInfo({ appVersion: '0.6.7', versions, engine: mpv, server: { status: 'failed' } }), /^Server: offline$/m)
})
t('debug: web build (no Electron versions)', () => {
  const w = r.debugInfo({ appVersion: '0.6.7', versions: null, engine: { engine: 'builtin' }, server: ping }).split('\n')
  assert.deepEqual(w.map((l) => l.split(' ')[0]), ['Rimelight', 'Engine:', 'Server:'])
})

// The rig's account and this machine, as they'd be set in the app.
const secrets = [
  'admin', // rig user name
  'test1234', // rig password
  'http://127.0.0.1:4533',
  '127.0.0.1',
  '4533',
  os.hostname(),
  os.userInfo().username,
  os.homedir(),
  '/tmp/rimelight-rig',
  'enc:1234',
  'a1b2c3d4e5f6', // a token
].filter((s) => s && s.length >= 4)
t('debug: no user name, address, host, path or token (real values)', () => {
  for (const s of secrets) assert.ok(!text.includes(s), `contains ${s}`)
})

// Hostile values in every field: no address, path or query part gets through.
const evil = 'http://admin:test1234@nd.example.org:4533/rest?u=admin&t=a1b2c3d4e5f6&s=salt&p=enc:1234 C:\\Users\\toni /home/toni'
const hostile = r.debugInfo({
  appVersion: evil,
  versions: { electron: evil, chromium: evil, node: evil, os: { type: evil, arch: evil, release: evil } },
  engine: { engine: 'mpv', mpvVersion: evil },
  server: { status: 'ok', type: evil, serverVersion: evil, version: evil },
})
t('debug: hostile values lose every address and path part', () => {
  const values = hostile.split('\n').map((l) => l.replace(/^(OS|Engine|Server): /, ''))
  for (const v of values) {
    for (const c of ['/', '\\', ':', '@', '?', '=', '&']) assert.ok(!v.includes(c), `"${c}" in ${v}`)
  }
  for (const s of ['http', 'admin', 'test1234', 'example', 'toni', 'a1b2c3d4e5f6', 'salt']) assert.ok(!hostile.includes(s), `contains ${s}`)
  assert.match(hostile, /^Rimelight unknown$/m)
})
t('debug: every value at most 60 characters', () => {
  assert.ok(r.cleanToken('x'.repeat(500)).length <= 60)
})

// The main process answers with versions only (no host, user or path).
t('main: the versions channel reads no host name, user or path', () => {
  const src = fs.readFileSync(path.join(root, 'electron/main/core/about.ts'), 'utf8')
  for (const s of ['hostname', 'userInfo', 'homedir', 'getPath', 'process.env', 'cwd']) assert.ok(!src.includes(s), `uses ${s}`)
})

console.log(`\n${passed} passed, ${failed} failed`)
