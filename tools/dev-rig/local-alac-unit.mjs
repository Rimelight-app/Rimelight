// ALAC under "Music on this computer": the FLAC cache and its mpv runs
// (electron/main/core/local-library/convert.ts), and which tracks the scanner
// reads again (scanner.ts). mpv is played by a small Node script here, so the
// check runs anywhere; tools/dev-rig/e2e-local-alac.mjs uses the real mpv.
// Usage: node tools/dev-rig/local-alac-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const load = (p) => import(pathToFileURL(path.resolve(here, '../..', p)).href)
const cv = await load('electron/main/core/local-library/convert.ts')
const scanner = await load('electron/main/core/local-library/scanner.ts')

let passed = 0
let failed = 0
const t = async (name, fn) => {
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

// ---- a pretend mpv: copies the input to --o=, or fails, hangs, writes nothing
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-alac-'))
const fake = path.join(tmp, 'fake-mpv.mjs')
const runs = path.join(tmp, 'runs.txt')
fs.writeFileSync(
  fake,
  `import fs from 'node:fs'
const args = process.argv.slice(2)
const mode = fs.readFileSync(${JSON.stringify(path.join(tmp, 'mode'))}, 'utf8').trim()
fs.appendFileSync(${JSON.stringify(runs)}, JSON.stringify(args) + '\\n')
const out = args.find((a) => a.startsWith('--o='))?.slice(4)
if (mode === 'fail') process.exit(2)
if (mode === 'hang') setInterval(() => {}, 1000)
else if (mode === 'empty') process.exit(0)
else setTimeout(() => { fs.writeFileSync(out, fs.readFileSync(args[0])); process.exit(0) }, mode === 'slow' ? 300 : 0)
`,
)
const mode = (m) => fs.writeFileSync(path.join(tmp, 'mode'), m)
const runCount = () => (fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8').trim().split('\n').filter(Boolean).length : 0)
const lastRun = () => JSON.parse(fs.readFileSync(runs, 'utf8').trim().split('\n').at(-1))
const mpv = () => [process.execPath, fake]

const src = (name, bytes) => {
  const p = path.join(tmp, name)
  fs.writeFileSync(p, Buffer.alloc(bytes, 7))
  return p
}
const track = (id, bytes, mtime = 1000) => ({ id, path: src(`${id}.m4a`, bytes), mtime, codec: 'ALAC' })
const cacheDir = (n) => path.join(tmp, `cache-${n}`)
const ls = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [])

// ---- which tracks are ALAC ----
await t('ALAC codec: converted', () => assert.equal(cv.isAlacTrack({ codec: 'ALAC' }), true))
await t('AAC, FLAC or no codec: not converted', () => {
  assert.equal(cv.isAlacTrack({ codec: 'MPEG-4/AAC' }), false)
  assert.equal(cv.isAlacTrack({ codec: 'FLAC' }), false)
  assert.equal(cv.isAlacTrack({}), false)
})
await t('mpv command: no config, no cover art, FLAC out', () => {
  const a = cv.mpvConvertArgs('/m/in.m4a', '/c/out.flac.part')
  assert.deepEqual(a, ['/m/in.m4a', '--no-config', '--vid=no', '--sid=no', '--o=/c/out.flac.part', '--of=flac', '--oac=flac'])
})

// ---- the cache ----
mode('copy')
const c1 = cv.createConverter({ dir: cacheDir(1), mpv })
const a = track('tr-aaaa', 100)
let first
await t('first play: mpv converts once, into <id>-<mtime>.flac', async () => {
  first = await c1.flacFor(a)
  assert.equal(path.basename(first), 'tr-aaaa-1000.flac')
  assert.equal(fs.readFileSync(first).length, 100)
  assert.equal(runCount(), 1)
})
await t('mpv writes to .part, renamed when done (nothing left behind)', () => {
  assert.ok(lastRun().some((x) => x.endsWith('tr-aaaa-1000.flac.part')))
  assert.deepEqual(ls(cacheDir(1)), ['tr-aaaa-1000.flac'])
})
await t('second play: from the cache, mpv not run', async () => {
  assert.equal(await c1.flacFor(a), first)
  assert.equal(runCount(), 1)
})
await t('after a restart (new converter, same folder): still the cache', async () => {
  const again = cv.createConverter({ dir: cacheDir(1), mpv })
  assert.equal(await again.flacFor(a), first)
  assert.equal(runCount(), 1)
})
await t('a song asked for twice at once shares one conversion', async () => {
  mode('slow')
  const b = track('tr-bbbb', 50)
  const [x, y] = await Promise.all([c1.flacFor(b), c1.flacFor(b)])
  assert.equal(x, y)
  assert.equal(runCount(), 2)
  mode('copy')
})
await t('the file changed (new mtime): converted again', async () => {
  const p = await c1.flacFor({ ...a, mtime: 2000 })
  assert.equal(path.basename(p), 'tr-aaaa-2000.flac')
  assert.equal(runCount(), 3)
})

// ---- failures: never a crash or a hang ----
await t('no mpv: fails with no-mpv, nothing written', async () => {
  const c = cv.createConverter({ dir: cacheDir(2), mpv: () => null })
  await assert.rejects(c.flacFor(track('tr-cccc', 10)), (e) => e instanceof cv.ConvertError && e.reason === 'no-mpv')
  assert.deepEqual(ls(cacheDir(2)), [])
})
await t('mpv binary missing on disk: fails, no crash', async () => {
  const c = cv.createConverter({ dir: cacheDir(3), mpv: () => [path.join(tmp, 'nonexistent-mpv')] })
  await assert.rejects(c.flacFor(track('tr-dddd', 10)), (e) => e instanceof cv.ConvertError && e.reason === 'failed')
})
await t('mpv exits with an error (e.g. no encoding support): failed, no .part left', async () => {
  mode('fail')
  const c = cv.createConverter({ dir: cacheDir(4), mpv })
  await assert.rejects(c.flacFor(track('tr-eeee', 10)), (e) => e.reason === 'failed')
  assert.deepEqual(ls(cacheDir(4)), [])
})
await t('after a failure the next play tries again', async () => {
  mode('copy')
  const c = cv.createConverter({ dir: cacheDir(4), mpv })
  assert.equal(path.basename(await c.flacFor(track('tr-eeee', 10))), 'tr-eeee-1000.flac')
})
await t('mpv exits 0 but writes nothing: failed', async () => {
  mode('empty')
  const c = cv.createConverter({ dir: cacheDir(5), mpv })
  await assert.rejects(c.flacFor(track('tr-ffff', 10)), (e) => e.reason === 'failed')
  assert.deepEqual(ls(cacheDir(5)), [])
})
await t('mpv hangs: stopped after the timeout, failed, no .part left', async () => {
  mode('hang')
  const c = cv.createConverter({ dir: cacheDir(6), mpv, timeoutMs: 500 })
  const t0 = Date.now()
  await assert.rejects(c.flacFor(track('tr-gggg', 10)), (e) => e.reason === 'failed')
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`)
  await new Promise((r) => setTimeout(r, 200))
  assert.deepEqual(ls(cacheDir(6)), [])
})

// ---- the 1 GB cap (here: 250 bytes) ----
await t('over the cap: the least recently played go first, the new one stays', async () => {
  mode('copy')
  const dir = cacheDir(7)
  const c = cv.createConverter({ dir, mpv, capBytes: 250 })
  const old1 = await c.flacFor(track('tr-0001', 100))
  fs.utimesSync(old1, new Date(1e9), new Date(1e9))
  const old2 = await c.flacFor(track('tr-0002', 100))
  fs.utimesSync(old2, new Date(2e9), new Date(2e9))
  // Played again: now the newest of the two.
  await c.flacFor(track('tr-0001', 100))
  await c.flacFor(track('tr-0003', 100))
  assert.deepEqual(ls(dir), ['tr-0001-1000.flac', 'tr-0003-1000.flac'])
})
await t('a single file bigger than the cap is still served', async () => {
  const dir = cacheDir(8)
  const c = cv.createConverter({ dir, mpv, capBytes: 50 })
  const p = await c.flacFor(track('tr-big', 100))
  assert.ok(fs.existsSync(p))
})
await t('the default cap is 1 GB', () => assert.equal(cv.CACHE_CAP_BYTES, 1024 ** 3))

// ---- the scanner reads old .m4a entries once more ----
await t('scanner: .m4a or .mp4 without a codec is read again', () => {
  assert.equal(scanner.needsCodec({ suffix: 'm4a' }), true)
  assert.equal(scanner.needsCodec({ suffix: 'mp4' }), true)
})
await t('scanner: .m4a with a codec, or any other file, is not', () => {
  assert.equal(scanner.needsCodec({ suffix: 'm4a', codec: 'ALAC' }), false)
  assert.equal(scanner.needsCodec({ suffix: 'flac' }), false)
  assert.equal(scanner.needsCodec({ suffix: 'mp3' }), false)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
