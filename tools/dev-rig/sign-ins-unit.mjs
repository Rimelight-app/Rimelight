// Sign-ins in the system's safe storage (0.8.0): the protected file
// (electron/main/core/sign-ins-box.ts) and the move from the old place
// (src/store/sign-ins.ts), with a pretend system that has a keyring, has
// none, is locked, or got another one. Never may a token be in neither place.
// In the app, with a real keyring: e2e-safe-storage.mjs.
// Usage: node tools/dev-rig/sign-ins-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { importApp } from './lib/bundle.mjs'
import { load } from './lib/styles.mjs'

const { createSignInsBox, protectedOnLinux } = await load('electron/main/core/sign-ins-box.ts')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 12).join('\n      ')}`)
  }
}

/** Like Chromium on Linux: without a key it uses a known one and says "v10". */
function system(key = 'k1') {
  const s = { key, wait: null, breakReading: false }
  s.encrypt = async (text) => {
    await s.wait
    return Buffer.from(s.key ? `v11${s.key}|${text}` : `v10known|${text}`)
  }
  s.decrypt = async (box) => {
    await s.wait
    const [, mark, key, text] = /^(v1[01])(.*?)\|([\s\S]*)$/.exec(box.toString())
    if (mark === 'v11' && key !== s.key) throw new Error('another key')
    return s.breakReading ? '{}' : text
  }
  return s
}
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-ins-'))
let n = 0
const newFile = () => path.join(folder, `${++n}.json`)
const box = (file, s) => createSignInsBox({ file, encrypt: s.encrypt, decrypt: s.decrypt, isProtected: protectedOnLinux })
const A = 'toni@http://home'
const B = 'toni@http://away'

// ---------------------------------------------------------------- the file
await t('saved, and the next start has it', async () => {
  const f = newFile()
  assert.deepEqual(await box(f, system()).save({ [A]: 'ta', [B]: 'tb' }), { [A]: 'ta', [B]: 'tb' })
  assert.deepEqual(await box(f, system()).load(), { tokens: { [A]: 'ta', [B]: 'tb' }, stored: { [A]: 'ta', [B]: 'tb' }, closed: false })
})
await t('the file holds no token in the open and is only for the user', async () => {
  const f = newFile()
  await box(f, system()).save({ [A]: 'secret-token' })
  // The pretend system doesn't hide anything itself; the box is base64.
  assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /secret-token/)
  if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o600)
})
await t('no keyring: says no, writes nothing', async () => {
  const f = newFile()
  assert.equal(await box(f, system(null)).save({ [A]: 'ta' }), null)
  assert.equal(fs.existsSync(f), false)
})
await t('read back wrong: says no', async () => {
  const s = system()
  s.breakReading = true
  assert.equal(await box(newFile(), s).save({ [A]: 'ta' }), null)
})
await t("locked: says so, and saving then doesn't touch the file", async () => {
  const f = newFile()
  await box(f, system()).save({ [A]: 'ta', [B]: 'tb' })
  const was = fs.readFileSync(f, 'utf8')
  const b = box(f, system(null))
  assert.deepEqual(await b.load(), { tokens: {}, stored: {}, closed: true })
  assert.equal(await b.save({ [A]: 'new', [B]: '' }), null)
  assert.equal(await b.save({}), null)
  assert.equal(fs.readFileSync(f, 'utf8'), was)
})
await t('another keyring: not "locked"; the next sign-in replaces it', async () => {
  const f = newFile()
  await box(f, system('k1')).save({ [A]: 'ta' })
  const b = box(f, system('k2'))
  assert.deepEqual(await b.load(), { tokens: {}, stored: {}, closed: false })
  assert.deepEqual(await b.save({ [A]: 'new' }), { [A]: 'new' })
  assert.deepEqual((await box(f, system('k2')).load()).stored, { [A]: 'new' })
})
for (const [what, text] of [['cut off', '{"v":1,"bo'], ['empty', ''], ['of another version', '{"v":9,"box":"eA=="}'], ['no sign-ins in it', JSON.stringify({ v: 1, box: Buffer.from('v11k1|[1]').toString('base64') })]])
  await t(`a file that is ${what}: nothing is known, saving works`, async () => {
    const f = newFile()
    fs.writeFileSync(f, text)
    const b = box(f, system())
    assert.deepEqual(await b.load(), { tokens: {}, stored: {}, closed: false })
    assert.deepEqual(await b.save({ [A]: 'ta' }), { [A]: 'ta' })
  })
await t('an unknown token keeps what the file has; who is gone goes', async () => {
  const f = newFile()
  await box(f, system()).save({ [A]: 'ta', [B]: 'tb' })
  assert.deepEqual(await box(f, system()).save({ [A]: 'new', [B]: '' }), { [A]: 'new', [B]: 'tb' })
  assert.deepEqual(await box(f, system()).save({ [A]: '' }), { [A]: 'new' })
})
await t('the last one signed out: no file', async () => {
  const f = newFile()
  const b = box(f, system())
  await b.save({ [A]: 'ta' })
  assert.deepEqual(await b.save({}), {})
  assert.equal(fs.existsSync(f), false)
  assert.deepEqual((await b.load()).tokens, {})
})
await t('the page loads again while a save still waits: it has the new token, not as stored', async () => {
  const s = system()
  let open
  s.wait = new Promise((r) => (open = r))
  const b = box(newFile(), s)
  const saving = b.save({ [A]: 'ta' })
  assert.deepEqual(await b.load(), { tokens: { [A]: 'ta' }, stored: {}, closed: false })
  open()
  assert.deepEqual(await saving, { [A]: 'ta' })
  assert.deepEqual((await b.load()).stored, { [A]: 'ta' })
})
await t('two saves at once: the last one is in the file', async () => {
  const f = newFile()
  const b = box(f, system())
  await Promise.all([b.save({ [A]: '1' }), b.save({ [A]: '2' }), b.save({ [A]: '3' })])
  assert.deepEqual((await box(f, system()).load()).stored, { [A]: '3' })
})
await t('what the page sends is checked', async () => {
  const b = box(newFile(), system())
  for (const wrong of [null, [], 'x', { [A]: 1 }, { [A]: null }]) assert.equal(await b.save(wrong), null)
})

// ---------------------------------------------------------------- the window
class Storage {
  map = new Map()
  getItem = (k) => this.map.get(k) ?? null
  setItem = (k, v) => {
    this.map.set(k, String(v))
  }
  removeItem = (k) => {
    this.map.delete(k)
  }
}
const app = (url, password, more = {}) => ({ state: { data: { url, username: 'toni', password, isServerConfigured: true }, pages: {}, ...more }, version: 1 })
const servers = (...list) => ({ state: { servers: list.map(([url, password]) => ({ id: `toni@${url}`, name: 'x', url, username: 'toni', password })), autoSelectFastest: false }, version: 0 })
const MD5 = 'a'.repeat(32)

/** A start of the app's window: the old place, the system, and the file. */
async function start({ file = newFile(), sys = system(), storage = new Storage(), app: a, servers: s } = {}) {
  if (a) storage.setItem('app_store', JSON.stringify(a))
  if (s) storage.setItem('clearplay_servers', JSON.stringify(s))
  const main = box(file, sys)
  const answer = await Promise.race([main.load(), sleep(60).then(() => ({ tokens: {}, stored: {}, closed: true }))])
  let onOpened = () => {}
  const reloads = []
  globalThis.localStorage = storage
  globalThis.window = Object.assign(globalThis, {
    api: { signIns: { load: () => answer, save: (x) => main.save(structuredClone(x)), onOpened: (f) => (onOpened = f) } },
    location: { reload: () => reloads.push(1) },
  })
  const m = await importApp(`export * from './store/sign-ins'`)
  const store = m.signInStorage()
  const appSaved = store.getItem('app_store')
  const serversSaved = store.getItem('clearplay_servers')
  m.startSignIns()
  await sleep(30)
  const old = (k) => JSON.parse(storage.getItem(k) ?? 'null')
  return {
    file, sys, storage, main, store, reloads, appSaved, serversSaved,
    kept: () => m.useSignIns.getState(),
    opened: () => onOpened(),
    inOld: () => [old('app_store')?.state.data.password, ...(old('clearplay_servers')?.state.servers ?? []).map((x) => x.password)],
    inFile: async () => (await box(file, sys).load()).stored,
  }
}

await t('from 0.7.5: signed in at once; then in the file and out of the old place', async () => {
  const w = await start({ app: app('http://home', MD5), servers: servers(['http://home', MD5], ['http://away', 'b']) })
  assert.equal(w.appSaved.state.data.password, MD5)
  assert.deepEqual(w.serversSaved.state.servers.map((x) => x.password), [MD5, 'b'])
  assert.deepEqual(w.inOld(), ['', '', ''])
  assert.deepEqual(await w.inFile(), { [A]: MD5, [B]: 'b' })
  assert.equal(w.kept().kept, 'safe')
  // The rest of what is saved there is untouched.
  assert.equal(JSON.parse(w.storage.getItem('app_store')).state.data.url, 'http://home')
  // The next start.
  const again = await start(w)
  assert.equal(again.appSaved.state.data.password, MD5)
  assert.deepEqual(again.serversSaved.state.servers.map((x) => x.password), [MD5, 'b'])
  assert.equal(again.kept().kept, 'safe')
})
await t('0.7.5 with the password itself ("enc:"): becomes its token', async () => {
  const hex = Buffer.from('test1234').toString('hex')
  const w = await start({ app: app('http://home', `enc:${hex}`), servers: servers(['http://home', `enc:${hex}`]) })
  const token = w.appSaved.state.data.password
  assert.match(token, /^[0-9a-f]{32}$/)
  assert.deepEqual(await w.inFile(), { [A]: token })
  assert.deepEqual(w.inOld(), ['', ''])
})
await t('no keyring: everything stays as in 0.7.5, and it says so', async () => {
  const w = await start({ sys: system(null), app: app('http://home', MD5), servers: servers(['http://home', MD5]) })
  assert.deepEqual(w.inOld(), [MD5, MD5])
  assert.equal(w.kept().kept, 'open')
  assert.equal(fs.existsSync(w.file), false)
  // Saving a setting later doesn't lose it either.
  w.store.setItem('app_store', app('http://home', MD5, { pages: { a: 1 } }))
  await sleep(30)
  assert.deepEqual(w.inOld(), [MD5, MD5])
  // A keyring is there at a later start: it moves then.
  const later = await start({ ...w, sys: system() })
  assert.deepEqual(later.inOld(), ['', ''])
  assert.equal(later.kept().kept, 'safe')
})
await t('the move is stopped half-way: the old copy is still there', async () => {
  const sys = system()
  sys.wait = new Promise(() => {})
  const w = await start({ sys, app: app('http://home', MD5), servers: servers(['http://home', MD5]) })
  assert.deepEqual(w.inOld(), [MD5, MD5])
  // Also when a setting is saved meanwhile.
  w.store.setItem('app_store', app('http://home', MD5, { pages: { a: 1 } }))
  assert.deepEqual(w.inOld(), [MD5, MD5])
})
await t('the file can not be read back: the old copy stays', async () => {
  const sys = system()
  sys.breakReading = true
  const w = await start({ sys, app: app('http://home', MD5) })
  assert.deepEqual(w.inOld(), [MD5])
  assert.equal(w.kept().kept, 'open')
})
await t('a new sign-in never stands in the old place', async () => {
  const w = await start()
  const seen = []
  const set = w.storage.setItem
  w.storage.setItem = (k, v) => {
    seen.push(v)
    set(k, v)
  }
  w.store.setItem('app_store', app('http://home', MD5))
  await sleep(30)
  assert.equal(seen.some((v) => v.includes(MD5)), false)
  assert.deepEqual(await w.inFile(), { [A]: MD5 })
  assert.equal(w.kept().kept, 'safe')
})
await t('… but without a keyring it does, or it would be lost', async () => {
  const w = await start({ sys: system(null) })
  w.store.setItem('app_store', app('http://home', MD5))
  await sleep(30)
  assert.deepEqual(w.inOld(), [MD5])
})
await t('another server is added, used, and one removed', async () => {
  const w = await start({ app: app('http://home', MD5), servers: servers(['http://home', MD5]) })
  w.store.setItem('clearplay_servers', servers(['http://home', MD5], ['http://away', 'b']))
  await sleep(30)
  assert.deepEqual(await w.inFile(), { [A]: MD5, [B]: 'b' })
  w.store.setItem('app_store', app('http://away', 'b'))
  w.store.setItem('clearplay_servers', servers(['http://away', 'b']))
  await sleep(30)
  assert.deepEqual(await w.inFile(), { [B]: 'b' })
  assert.deepEqual(w.inOld(), ['', ''])
})
await t('signed out everywhere: the file is gone', async () => {
  const w = await start({ app: app('http://home', MD5) })
  w.store.setItem('app_store', { state: { data: { url: '', username: '', password: '' } }, version: 1 })
  await sleep(30)
  assert.equal(fs.existsSync(w.file), false)
  assert.equal(w.kept().kept, null)
})
await t('locked: no token, says so; the file and who it was stay', async () => {
  const first = await start({ app: app('http://home', MD5), servers: servers(['http://home', MD5], ['http://away', 'b']) })
  const w = await start({ ...first, sys: system(null) })
  assert.equal(w.appSaved.state.data.password, '')
  assert.equal(w.appSaved.state.data.url, 'http://home')
  assert.equal(w.kept().locked, true)
  // Signing in by hand works for now, unprotected …
  w.store.setItem('app_store', app('http://home', 'by-hand'))
  await sleep(30)
  assert.deepEqual(w.inOld(), ['by-hand', 'by-hand', ''])
  // … and at the next start with the keyring everybody is in the file.
  const next = await start({ ...w, sys: system() })
  assert.equal(next.appSaved.state.data.password, 'by-hand')
  assert.deepEqual(await next.inFile(), { [A]: 'by-hand', [B]: 'b' })
  assert.deepEqual(next.inOld(), ['', '', ''])
})
await t('the keyring opens late: the window loads again, but not when signed in by hand', async () => {
  const first = await start({ app: app('http://home', MD5) })
  const sys = system()
  let open
  sys.wait = new Promise((r) => (open = r))
  const w = await start({ ...first, sys })
  assert.equal(w.kept().locked, true)
  open()
  await sleep(20)
  w.opened()
  assert.equal(w.reloads.length, 1)
  w.store.setItem('app_store', app('http://home', 'by-hand'))
  w.opened()
  assert.equal(w.reloads.length, 1)
  await sleep(30)
  assert.deepEqual(await w.inFile(), { [A]: 'by-hand' })
})
await t('0.7.5 was used in between: its sign-in counts', async () => {
  const w = await start({ app: app('http://home', MD5) })
  const next = await start({ ...w, app: app('http://home', 'newer') })
  assert.equal(next.appSaved.state.data.password, 'newer')
  assert.deepEqual(await next.inFile(), { [A]: 'newer' })
  assert.deepEqual(next.inOld(), [''])
})
await t('a damaged old place: no error', async () => {
  const storage = new Storage()
  storage.setItem('app_store', '{"state":')
  const w = await start({ storage })
  assert.equal(w.appSaved, null)
})

fs.rmSync(folder, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
