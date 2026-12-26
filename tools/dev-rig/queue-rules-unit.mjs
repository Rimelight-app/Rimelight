// What each command does to the queue (src/playback/queue-rules.ts), what is
// written when it is saved (queue-saver.ts), and how often mpv may be started
// again (restart-rules.ts). Plain functions and a pretend database.
// Usage: node tools/dev-rig/queue-rules-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { importApp } from './lib/bundle.mjs'

globalThis.window ??= globalThis
const app = await importApp(`
export * from '@/playback/queue-rules'
export { queueDb } from '@/playback/queue-db'
export { readSavedQueue, saveQueue, queueSaved } from '@/playback/queue-saver'
export { mayRestart, RESTART_WINDOW_MS } from '@/playback/restart-rules'
export { set as oldSet, get as oldGet } from 'idb-keyval'
`)
const { queueDb } = app
let failed = 0
let passed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message).split('\n').slice(0, 5).join(' ')}`)
    process.exitCode = 1
  }
}
const song = (id, more = {}) => ({ id, title: `t${id}`, ...more })
const songs = (...ids) => ids.map((id) => song(id))
const ids = (list) => list.map((s) => s.id).join(' ')
const at = (q) => app.songAt(q)?.id
const abc = () => app.newQueue(songs('a', 'b', 'c', 'd'), 1, false)

// ---------------------------------------------------------------- commands
await t('a new queue: the song picked, every entry with its own key', () => {
  const q = abc()
  assert.equal(at(q), 'b')
  assert.equal(new Set(q.currentList.map((s) => s.queueKey)).size, 4)
  assert.equal(q.originalList, q.currentList)
})
await t('a new queue, shuffled: all songs, its own order kept beside it', () => {
  const q = app.newQueue(songs('a', 'b', 'c', 'd'), 0, true)
  assert.equal(ids([...q.currentList].sort((x, y) => (x.id < y.id ? -1 : 1))), 'a b c d')
  assert.equal(ids(q.originalList), 'a b c d')
  assert.equal(q.shuffledList, q.currentList)
  assert.equal(q.isShuffleActive, true)
})
await t('play next / add to queue: the playing song stays the playing one', () => {
  const next = app.addNext(abc(), songs('x', 'd'))
  assert.equal(ids(next.currentList), 'a b x d c')
  assert.equal(at(next), 'b')
  const last = app.addLast(abc(), songs('x', 'a'))
  assert.equal(ids(last.currentList), 'b c d x a')
  assert.equal(at(last), 'b')
})
await t('drag: over the playing song and with it', () => {
  assert.equal(at(app.moveEntry(abc(), 3, 0)), 'b')
  assert.equal(at(app.moveEntry(abc(), 1, 3)), 'b')
  assert.equal(ids(app.moveEntry(abc(), 1, 3).currentList), 'a c d b')
  assert.equal(app.moveEntry(abc(), 1, 1), null)
  assert.equal(app.moveEntry(abc(), 1, 9), null)
})
await t('the same song twice: a drag follows the copy that plays', () => {
  const q = app.newQueue(songs('a', 'b', 'a', 'c'), 2, false)
  const moved = app.moveEntry(q, 0, 3)
  assert.equal(moved.currentSongIndex, 1)
  assert.equal(moved.currentList[1].queueKey, q.currentList[2].queueKey)
})
await t('shuffle on and off: the song goes on, the order comes back', () => {
  const on = app.toggleShuffled(abc())
  assert.equal(at(on), 'b')
  assert.equal(on.currentSongIndex, 0)
  const off = app.toggleShuffled(on)
  assert.equal(ids(off.currentList), 'a b c d')
  assert.equal(at(off), 'b')
})
await t('a heart: a new object for that song only', () => {
  const q = app.toggleShuffled(abc())
  const next = app.withSongChanged(q, 'c', (s) => ({ ...s, starred: 'now' }))
  const changed = (a, b) => a.filter((s, i) => s !== b[i]).length
  assert.equal(changed(next.currentList, q.currentList), 1)
  assert.equal(changed(next.originalList, q.originalList), 1)
  // The same entry in both orders is still one object.
  const c = (list) => list.find((s) => s.id === 'c')
  assert.equal(c(next.currentList), c(next.originalList))
})
await t('a heart for a song that is not in the queue changes nothing', () => {
  const q = abc()
  assert.equal(app.withSongChanged(q, 'zz', (s) => ({ ...s })).currentList, q.currentList)
})
await t('every copy of a song goes; one entry goes and comes back', () => {
  const q = app.newQueue(songs('a', 'b', 'a', 'c'), 3, false)
  assert.equal(ids(app.withoutSong(q, 'a').queue.currentList), 'b c')
  // Two copies before the playing song: the same song goes on.
  const more = app.withoutSong(app.newQueue(songs('a', 'b', 'a', 'c', 'd'), 3, false), 'a')
  assert.deepEqual([at(more.queue), more.wasCurrent], ['c', false])
  assert.equal(app.withoutSong(app.newQueue(songs('a', 'b', 'a'), 2, false), 'a').wasCurrent, true)
  const one = app.withoutEntry(q, q.currentList[2].queueKey)
  assert.equal(ids(one.queue.currentList), 'a b c')
  assert.equal(at(one.queue), 'c')
  assert.equal(ids(app.withEntryBack(one.queue, one.removed).currentList), 'a b a c')
})

await t('songs of another server go; what is left stays in place', () => {
  const q = app.newQueue(songs('a', 'tr-1', 'b', 'tr-2'), 3, false)
  const next = app.withoutSongs(q, (s) => !s.id.startsWith('tr-'))
  assert.equal(ids(next.currentList), 'tr-1 tr-2')
  assert.equal(at(next), 'tr-2')
  assert.equal(app.withoutSongs(q, () => false), q)
  assert.equal(app.withoutSongs(q, () => true).currentList.length, 0)
})

// ---------------------------------------------------------------- saving
const puts = { songs: 0, order: 0, place: 0 }
const count = { ...queueDb }
queueDb.putSongs = (list) => {
  puts.songs += list.length
  return count.putSongs(list)
}
queueDb.putQueue = (order, place) => {
  puts.order += order ? 1 : 0
  puts.place++
  return count.putQueue(order, place)
}
const save = async (q) => {
  Object.assign(puts, { songs: 0, order: 0, place: 0 })
  app.saveQueue(q)
  await app.queueSaved()
  return { ...puts }
}
const big = app.newQueue(Array.from({ length: 10_000 }, (_, i) => song(`s${i}`)), 0, false)
await t('0.7.5\'s queue is taken over and its record stays', async () => {
  const old = abc()
  await app.oldSet('player_songlist', { ...old, currentSong: old.currentList[1] })
  const q = await app.readSavedQueue(false)
  assert.equal(ids(q.currentList), 'a b c d')
  assert.equal(at(q), 'b')
  assert.deepEqual(await save(q), { songs: 4, order: 1, place: 1 })
  assert.equal((await app.oldGet('player_songlist')).currentList.length, 4)
})
await t('a big queue is written once', async () => {
  assert.deepEqual(await save(big), { songs: 10_000, order: 1, place: 1 })
})
let now = big
await t('a song change writes the place and nothing else', async () => {
  now = { ...now, currentSongIndex: 41 }
  assert.deepEqual(await save(now), { songs: 0, order: 0, place: 1 })
})
await t('one more song writes one song and the order', async () => {
  now = app.addLast(now, songs('new'))
  assert.deepEqual(await save(now), { songs: 1, order: 1, place: 1 })
})
await t('a heart writes one song', async () => {
  now = app.withSongChanged(now, 's77', (s) => ({ ...s, starred: 'x' }))
  assert.deepEqual(await save(now), { songs: 1, order: 1, place: 1 })
})
await t('it comes back as it was', async () => {
  const q = await app.readSavedQueue(false)
  assert.equal(q.currentList.length, 10_001)
  assert.equal(at(q), 's41')
  assert.equal(q.currentList[77].starred, 'x')
  assert.equal(q.originalList, q.currentList)
})
await t('a new queue replaces it; nothing of the old one stays', async () => {
  await save(abc())
  const { songs: all, order } = await queueDb.read()
  assert.equal(ids(all.sort((x, y) => (x.id < y.id ? -1 : 1))), 'a b c d')
  assert.equal(order.current.length, 4)
})
await t('shuffled: both orders come back', async () => {
  const q = app.toggleShuffled(app.newQueue(songs('a', 'b', 'c', 'd', 'e'), 1, false))
  await save(q)
  const back = await app.readSavedQueue(true)
  assert.equal(ids(back.currentList), ids(q.currentList))
  assert.equal(ids(back.originalList), 'a b c d e')
  assert.equal(at(back), 'b')
})
await t('stopped in the middle of writing a new queue: the old one is whole', async () => {
  await save(abc())
  // The songs of the new queue arrive, its order doesn't.
  await count.putSongs(big.currentList.slice(0, 500))
  const back = await app.readSavedQueue(false)
  assert.equal(ids(back.currentList), 'a b c d')
  assert.equal(at(back), 'b')
  // … and the leftovers go with the next change.
  await save(app.newQueue(songs('x', 'y'), 0, false))
  assert.equal((await queueDb.read()).songs.length, 2)
})
await t('an empty queue comes back empty', async () => {
  await save(app.EMPTY_QUEUE)
  assert.equal((await app.readSavedQueue(false)).currentList.length, 0)
})

// ---------------------------------------------------------------- mpv
await t('mpv is started again 3 times in 5 minutes, not more', () => {
  const T = 1_000_000
  assert.equal(app.mayRestart([], T), true)
  assert.equal(app.mayRestart([T - 9000, T - 5000], T), true)
  assert.equal(app.mayRestart([T - 9000, T - 5000, T - 1000], T), false)
  assert.equal(app.mayRestart([T - app.RESTART_WINDOW_MS - 1, T - 5000, T - 1000], T), true)
})
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(process.exitCode ?? 0)
