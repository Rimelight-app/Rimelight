// The library's threads (docs/library.md): every question gets an answer, also
// when the thread dies on it or was dead before. Without that a page would
// wait for ever. A real thread, no app.
// Usage: node tools/dev-rig/library-thread-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

const root = path.resolve(import.meta.dirname, '../..')
const { LibraryThread } = await import(pathToFileURL(path.join(root, 'electron/main/core/library/thread.ts')).href)
const make = () =>
  new LibraryThread(
    new Worker(
      `const { parentPort } = require('node:worker_threads')
       parentPort.on('message', ({ id, op, args }) => {
         if (op === 'exit') process.exit(3)
         if (op === 'throw') setTimeout(() => { throw new Error('out of memory') })
         else if (op !== 'silent') parentPort.postMessage({ id, value: args[0] ?? null })
       })`,
      { eval: true },
    ),
  )
const soon = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 3000))])
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${e.message}`)
  }
}
await t('answers go to who asked', async () => {
  const x = make()
  assert.deepEqual((await soon(Promise.all([x.ask('a', [1]), x.ask('b', [2])]))).map((r) => r.value), [1, 2])
  assert.equal(x.idle, true)
  await x.close()
})
for (const how of ['exit', 'throw'])
  await t(`the thread dies (${how}): whoever waits is told, and so is whoever asks later`, async () => {
    const x = make()
    const waiting = [x.ask('silent', []), x.ask(how, [])]
    for (const r of await soon(Promise.all(waiting))) assert.ok(r.error)
    assert.equal(x.dead, true)
    assert.ok((await soon(x.ask('a', [1]))).error)
    await soon(x.close())
  })
await t('closing is no death that anybody waits for', async () => {
  const x = make()
  await soon(x.close())
  assert.ok((await soon(x.ask('a', [1]))).error)
})
process.exit(failed ? 1 : 0)
