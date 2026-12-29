// When a playlist's songs may be changed by their places (0.8.2):
// src/service/playlist-order-rules.ts. In the app: e2e-playlist-order.mjs.
// Usage: node tools/dev-rig/playlist-order-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { countsHidden, mayRemove } = await import(
  pathToFileURL(path.join(root, 'src/service/playlist-order-rules.ts')).href
)
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const l = (s) => s.split('')
const server = (ids, o = {}) => ({ ids: l(ids), counted: ids.length, version: '0.66.0 (759695ae)', ...o })

t('which servers count the songs they leave out', () => {
  for (const [v, want] of [['0.64.2 (10114574)', true], ['0.58.0', true], ['v0.64.0', true], ['0.65.0 (b2debbb3)', false], ['0.66.0 (759695ae)', false], ['0.100.0', false], ['1.0.0', false], ['local', false], ['dev', true], ['', true], [undefined, true]])
    assert.equal(countsHidden(v), want, String(v))
})
t('removing: the server has what is on screen', () => {
  assert.equal(mayRemove(l('abcb'), server('abcb')), null)
  assert.equal(mayRemove(l('abcb'), server('abcb', { version: '0.64.2' })), null)
})
t('removing while a song is hidden: only from 0.65 on', () => {
  assert.equal(mayRemove(l('acd'), server('acd', { counted: 4, version: '0.64.2' })), 'missing')
  assert.equal(mayRemove(l('acd'), server('acd', { counted: 4, version: undefined })), 'missing')
  assert.equal(mayRemove(l('acd'), server('acd', { counted: 4 })), null)
  assert.equal(mayRemove(l('acd'), server('acd', { counted: 4, version: 'local' })), null)
})
t('removing from another list than the server has: never', () => {
  for (const other of ['abc', 'abdc', 'abcde', 'bcd', '', 'abcc'])
    assert.equal(mayRemove(l('abcd'), server(other)), 'changed', other)
  // The page still shows the song that has gone missing.
  assert.equal(mayRemove(l('abcd'), server('acd', { counted: 4 })), 'changed')
  assert.equal(mayRemove(l('abcd'), server('acd', { counted: 4, version: '0.64.2' })), 'missing')
})
t('a playlist that the server doesn\'t list: nothing is sure', () => {
  assert.equal(mayRemove(l('abc'), server('abc', { counted: -1, version: '0.64.2' })), 'missing')
})
t('somebody else\'s, a smart one, one from a file: never', () => {
  assert.equal(mayRemove(l('abc'), server('abc', { readonly: true })), 'readonly')
})
