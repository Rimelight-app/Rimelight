// The app's texts (0.8.0: our own small module instead of i18next).
//   - every key the code asks for by name has a text;
//   - plurals, placeholders and a missing key behave as before.
// Usage: node tools/dev-rig/texts-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { importApp } from './lib/bundle.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const en = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/en.json'), 'utf8'))
const has = (key) => {
  const at = (k) => k.split('.').reduce((o, x) => o?.[x], en)
  return typeof at(key) === 'string' || (typeof at(`${key}_one`) === 'string' && typeof at(`${key}_other`) === 'string')
}
const files = []
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.tsx?$/.test(e.name) && !/\.cy\.tsx$/.test(e.name)) files.push(p)
  }
}
walk(path.join(root, 'src'))
t('every text the code asks for by name exists', () => {
  const missing = []
  let n = 0
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8')
    for (const m of s.matchAll(/\bt\(\s*'([a-z][\w]*(?:\.[\w-]+)+)'/g)) {
      n++
      if (!has(m[1])) missing.push(`${m[1]} (${path.relative(root, f)})`)
    }
    // t(`a.b.${x}`): at least the group exists.
    for (const m of s.matchAll(/\bt\(\s*`([a-z][\w]*(?:\.[\w-]+)*)\.\$\{/g))
      if (typeof m[1].split('.').reduce((o, x) => o?.[x], en) !== 'object') missing.push(`${m[1]}.* (${path.relative(root, f)})`)
  }
  assert.ok(n > 300, `only ${n} found`)
  assert.deepEqual(missing, [])
})
const texts = await importApp("export * from '@/i18n'")
t('placeholders, plurals, a missing key', () => {
  assert.equal(texts.t('playlist.buttons.play', { name: 'Late {{x}} $1' }), 'Play Late {{x}} $1')
  assert.equal(texts.t('playlist.songCount', { count: 1 }), '1 song')
  assert.equal(texts.t('playlist.songCount', { count: 0 }), '0 songs')
  assert.equal(texts.t('playlist.songCount', { count: 12 }), '12 songs')
  assert.equal(texts.t('playlist.buttons.play', { name: undefined }), 'Play ')
  assert.equal(texts.t('nothing.like.this'), 'nothing.like.this')
})
t('nothing of the removed parts is left', () => {
  const s = JSON.stringify(en)
  for (const w of ['podcast', 'Podcast', 'episode', 'Discord', 'Subsonic']) assert.ok(!s.includes(w), w)
})
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
