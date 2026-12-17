// Liquid Glass lens maps (0.7.1): the cache stays within its limits by
// dropping unused maps, least recently used first, never one in use; map
// keys round sizes so near sizes share a map
// (src/app/components/liquid/lens-map.ts).
// Usage: node tools/dev-rig/lens-cache-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const { mapsToDrop, mapKey, mapScale } = await import(
  pathToFileURL(path.join(root, 'src/app/components/liquid/lens-map.ts')).href
)

let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${e.message}`)
  }
}
const map = (key, users, used, bytes = 1000) => ({ key, users, used, bytes })

t('within limits: nothing dropped', () => {
  assert.deepEqual(mapsToDrop([map('a', 0, 1), map('b', 1, 2)], 2, 1e6), [])
})
t('too many: the least recently used unused maps go first', () => {
  const m = [
    map('old', 0, 1),
    map('new', 0, 9),
    map('mid', 0, 5),
    map('busy', 2, 0),
  ]
  assert.deepEqual(mapsToDrop(m, 2, 1e9), ['old', 'mid'])
})
t('too many bytes: drops until under the byte limit', () => {
  const m = [map('a', 0, 1, 600), map('b', 0, 2, 600), map('c', 0, 3, 600)]
  assert.deepEqual(mapsToDrop(m, 10, 1000), ['a', 'b'])
})
t('maps in use are never dropped, even over the limit', () => {
  const m = [map('a', 1, 1), map('b', 3, 2), map('c', 1, 3)]
  assert.deepEqual(mapsToDrop(m, 1, 10), [])
})
t('48 maps / 24 MB limit holds for a long run of new sizes', () => {
  const cache = []
  for (let i = 0; i < 1000; i++) {
    cache.push(map(`k${i}`, i % 50 === 0 ? 1 : 0, i, 300_000))
    for (const k of mapsToDrop(cache, 48, 24 * 1024 * 1024))
      cache.splice(
        cache.findIndex((m) => m.key === k),
        1,
      )
    if (i % 50 === 0) cache.find((m) => m.key === `k${i}`).users = 0
  }
  assert.ok(cache.length <= 48, `${cache.length} maps`)
  assert.ok(cache.reduce((a, m) => a + m.bytes, 0) <= 24 * 1024 * 1024)
})
t('map keys: radius and bezel count, big maps are half size', () => {
  assert.notEqual(
    mapKey({ w: 100, h: 40, r: 20, bezel: 10 }),
    mapKey({ w: 100, h: 40, r: 22, bezel: 10 }),
  )
  assert.equal(mapScale(100, 100), 1)
  assert.equal(mapScale(400, 200), 0.5)
})

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
