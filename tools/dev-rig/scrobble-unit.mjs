// Rules for listens that wait for the server (src/service/scrobble-rules.ts):
// whose they are, how long they wait, and that nothing gets lost on the way.
// Usage: node tools/dev-rig/scrobble-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const r = await import(pathToFileURL(path.join(root, 'src/service/scrobble-rules.ts')).href)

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
const A = 'a@http://one'
const B = 'b@http://two'
const listen = (id, time, account = A, attempts = 0) => ({ id, title: id, artist: '', time, attempts, account })

for (const [what, data, answer] of [
  ['no answer', undefined, 'wait'],
  ['ok', { status: 'ok' }, 'sent'],
  ['wrong password (40)', { status: 'failed', error: { code: 40 } }, 'wait'],
  ['token not supported (41)', { status: 'failed', error: { code: 41 } }, 'wait'],
  ['not allowed (50)', { status: 'failed', error: { code: 50 } }, 'wait'],
  ['no such song (70)', { status: 'failed', error: { code: 70 } }, 'refused'],
  ['generic error (0)', { status: 'failed', error: { code: 0 } }, 'refused'],
]) t(`${what} -> ${answer}`, () => assert.equal(r.listenAnswer(data), answer))

t('without an answer a listen waits as long as it takes', () => {
  let list = [listen('x', 1)]
  for (let i = 0; i < 5000; i++) list = r.afterAnswer(list, list[0], 'wait')
  assert.deepEqual(list, [listen('x', 1)])
})
t('more than 500 listens can wait', () => {
  const list = Array.from({ length: 2000 }, (_, i) => listen(`s${i}`, i))
  assert.equal(r.listensOf(list, A).length, 2000)
})
t('refused by a server that answers: it goes after 50 times', () => {
  let list = [listen('x', 1)]
  for (let i = 1; i < 50; i++) list = r.afterAnswer(list, list[0], 'refused')
  assert.equal(list[0].attempts, 49)
  assert.deepEqual(r.afterAnswer(list, list[0], 'refused'), [])
})
t('sent: only that listen goes, also when more came meanwhile', () => {
  const first = listen('x', 1)
  assert.deepEqual(r.afterAnswer([first, listen('x', 2), listen('y', 3)], first, 'sent'), [listen('x', 2), listen('y', 3)])
})
t('the same song at the same moment for two accounts are two listens', () => {
  const mine = listen('x', 1, A)
  assert.deepEqual(r.afterAnswer([mine, listen('x', 1, B)], mine, 'sent'), [listen('x', 1, B)])
})
t('only the listens of the account signed in go out, oldest first', () => {
  const list = [listen('c', 3), listen('b', 2, B), listen('a', 1)]
  assert.deepEqual(r.listensOf(list, A).map((l) => l.id), ['a', 'c'])
  assert.deepEqual(r.listensOf(list, B).map((l) => l.id), ['b'])
})
t('listens from 0.7.5 have no account: they get the one signed in now', () => {
  const { account: _, ...old } = listen('x', 1)
  const list = r.withAccount([old, listen('y', 2, B)], A)
  assert.deepEqual(list, [listen('x', 1, A), listen('y', 2, B)])
  assert.equal(r.withAccount(list, B), list)
})
t('a login that is rejected keeps the attempts of 0.7.5 as they are', () => {
  const list = [listen('x', 1, A, 48)]
  assert.deepEqual(r.afterAnswer(list, list[0], 'wait'), list)
})
console.log(`\n${passed} passed, ${failed} failed`)
