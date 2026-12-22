// Taking one entry out of the queue and putting it back (0.7.5):
// src/utils/queue-entries.ts. In the app: e2e-queue-undo.mjs.
// Usage: node tools/dev-rig/queue-entries-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { freshEntries, matchKeys, removeEntry, restoreEntry, withKeys } = await import(
  pathToFileURL(path.join(root, 'src/utils/queue-entries.ts')).href
)
let n = 0
const t = (name, fn) => {
  try {
    fn()
    n++
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const songs = (s) => s.split('').map((id) => ({ id }))
const ids = (list) => list.map((s) => s.id).join('')
const queue = (order, current, over = {}) => {
  const list = withKeys(songs(order))
  return { currentList: list, originalList: list, shuffledList: [], currentSongIndex: current, originalSongIndex: current, ...over }
}

t('every entry gets its own key, once', () => {
  const list = withKeys(songs('ABAC'))
  assert.equal(new Set(list.map((s) => s.queueKey)).size, 4)
  assert.equal(withKeys(list), list, 'same list when all have one')
  const twice = withKeys([list[0], list[0]])
  assert.notEqual(twice[0].queueKey, twice[1].queueKey, 'a copied key is renewed')
  assert.notEqual(freshEntries(list)[0].queueKey, list[0].queueKey)
})
t('A B A C, the second A playing: removing the first A keeps the second', () => {
  const q = queue('ABAC', 2)
  const r = removeEntry(q, q.currentList[0].queueKey)
  assert.equal(ids(r.lists.currentList), 'BAC')
  assert.equal(ids(r.lists.originalList), 'BAC')
  assert.equal(r.lists.currentSongIndex, 1)
  assert.equal(r.lists.currentList[1].queueKey, q.currentList[2].queueKey)
  assert.equal(r.wasCurrent, false)
  const back = restoreEntry(r.lists, r.removed)
  assert.deepEqual(back.currentList, q.currentList)
  assert.deepEqual([back.currentSongIndex, back.originalSongIndex], [2, 2])
})
t('removing the playing copy: the next song takes its index', () => {
  const q = queue('ABAC', 2)
  const r = removeEntry(q, q.currentList[2].queueKey)
  assert.deepEqual([ids(r.lists.currentList), r.lists.currentSongIndex, r.wasCurrent, r.wasLast], ['ABC', 2, true, false])
  // Undo doesn't take the playback away from C.
  const back = restoreEntry(r.lists, r.removed)
  assert.deepEqual([ids(back.currentList), back.currentSongIndex], ['ABAC', 3])
})
t('the playing last song: the one before is selected, marked as last', () => {
  const q = queue('ABC', 2)
  const r = removeEntry(q, q.currentList[2].queueKey)
  assert.deepEqual([r.lists.currentSongIndex, r.wasCurrent, r.wasLast], [1, true, true])
})
t('the only song: an empty queue, and back', () => {
  const q = queue('A', 0)
  const r = removeEntry(q, q.currentList[0].queueKey)
  assert.equal(r.lists.currentList.length, 0)
  const back = restoreEntry(r.lists, r.removed)
  assert.deepEqual([ids(back.currentList), back.currentSongIndex], ['A', 0])
})
t('shuffled: every order loses and regains the same entry', () => {
  const original = withKeys(songs('ABACD'))
  const shuffled = [2, 4, 0, 3, 1].map((i) => original[i])
  const q = { currentList: shuffled, originalList: original, shuffledList: shuffled, currentSongIndex: 0, originalSongIndex: 2 }
  const r = removeEntry(q, original[0].queueKey)
  assert.deepEqual([ids(r.lists.currentList), ids(r.lists.originalList), ids(r.lists.shuffledList)], ['ADCB', 'BACD', 'ADCB'])
  assert.equal(r.lists.originalSongIndex, 1)
  const back = restoreEntry(r.lists, r.removed)
  assert.deepEqual([back.currentList, back.originalList, back.shuffledList], [shuffled, original, shuffled])
})
t('playback moved on: Undo leaves it where it is', () => {
  const q = queue('ABCD', 1)
  const r = removeEntry(q, q.currentList[0].queueKey)
  const later = { ...r.lists, currentSongIndex: 2 }
  const back = restoreEntry(later, r.removed)
  assert.equal(back.currentList[back.currentSongIndex].id, 'D')
})
t('any other edit since: no Undo', () => {
  const q = queue('ABCD', 1)
  const { lists, removed } = removeEntry(q, q.currentList[2].queueKey)
  const [a, b, d] = lists.currentList
  for (const list of [[b, a, d], [a, b], [a, b, d, ...withKeys(songs('E'))], []])
    assert.equal(restoreEntry({ ...lists, currentList: list }, removed), null)
  // A like or a rating replaces the objects, not the order.
  const liked = lists.currentList.map((s) => ({ ...s, starred: 'now' }))
  assert.ok(restoreEntry({ ...lists, currentList: liked }, removed))
})
t('an unknown key removes nothing', () => assert.equal(removeEntry(queue('AB', 0), 'nope'), null))
t('a queue saved before 0.7.5: copies are paired in order', () => {
  const list = withKeys(songs('BAA'))
  const other = matchKeys(list, songs('ABAC'))
  assert.equal(other[0].queueKey, list[1].queueKey)
  assert.equal(other[2].queueKey, list[2].queueKey)
  assert.equal(other[1].queueKey, list[0].queueKey)
  assert.ok(other[3].queueKey)
})
console.log(`${n} passed`)
