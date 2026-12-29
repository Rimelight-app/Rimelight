// When a playlist's songs may be changed by their places, and how a new order
// gets to the server (0.8.2): src/service/playlist-order-rules.ts. In the app:
// e2e-playlist-order.mjs.
// Usage: node tools/dev-rig/playlist-order-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { countsHidden, createOrders, inOrderOf, mayRemove, mayReorder } =
  await import(
    pathToFileURL(path.join(root, 'src/service/playlist-order-rules.ts')).href
  )
const t = async (name, fn) => {
  try {
    await fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const l = (s) => s.split('')
const server = (ids, o = {}) => ({
  ids: l(ids),
  counted: ids.length,
  version: '0.66.0 (759695ae)',
  ...o,
})

await t('which servers count the songs they leave out', () => {
  for (const [v, want] of [
    ['0.64.2 (10114574)', true],
    ['0.58.0', true],
    ['v0.64.0', true],
    ['0.65.0 (b2debbb3)', false],
    ['0.66.0 (759695ae)', false],
    ['0.100.0', false],
    ['1.0.0', false],
    ['local', false],
    ['dev', true],
    ['', true],
    [undefined, true],
  ])
    assert.equal(countsHidden(v), want, String(v))
})
await t('removing: the server has what is on screen', () => {
  assert.equal(mayRemove(l('abcb'), server('abcb')), null)
  assert.equal(
    mayRemove(l('abcb'), server('abcb', { version: '0.64.2' })),
    null,
  )
})
await t('removing while a song is hidden: only from 0.65 on', () => {
  assert.equal(
    mayRemove(l('acd'), server('acd', { counted: 4, version: '0.64.2' })),
    'missing',
  )
  assert.equal(
    mayRemove(l('acd'), server('acd', { counted: 4, version: undefined })),
    'missing',
  )
  assert.equal(mayRemove(l('acd'), server('acd', { counted: 4 })), null)
  assert.equal(
    mayRemove(l('acd'), server('acd', { counted: 4, version: 'local' })),
    null,
  )
})
await t('removing from another list than the server has: never', () => {
  for (const other of ['abc', 'abdc', 'abcde', 'bcd', '', 'abcc'])
    assert.equal(mayRemove(l('abcd'), server(other)), 'changed', other)
  // The page still shows the song that has gone missing.
  assert.equal(mayRemove(l('abcd'), server('acd', { counted: 4 })), 'changed')
  assert.equal(
    mayRemove(l('abcd'), server('acd', { counted: 4, version: '0.64.2' })),
    'missing',
  )
})
await t("a playlist that the server doesn't list: nothing is sure", () => {
  assert.equal(
    mayRemove(l('abc'), server('abc', { counted: -1, version: '0.64.2' })),
    'missing',
  )
})
await t("somebody else's, a smart one, one from a file: never", () => {
  assert.equal(
    mayRemove(l('abc'), server('abc', { readonly: true })),
    'readonly',
  )
})

// ---- another order
await t('a new order: only from the list that the server has', () => {
  assert.equal(mayReorder(l('abcb'), server('abcb')), null)
  assert.equal(
    mayReorder(l('abcb'), server('abcb', { version: '0.64.2' })),
    null,
  )
  for (const other of ['abc', 'abbc', 'abcbd', ''])
    assert.equal(mayReorder(l('abcb'), server(other)), 'changed', other)
  assert.equal(
    mayReorder(l('abc'), server('abc', { readonly: true })),
    'readonly',
  )
})
await t('a new order while a song is hidden: never, on no version', () => {
  for (const version of [
    '0.64.2',
    '0.65.0',
    '0.66.0',
    '1.2.0',
    'local',
    undefined,
  ])
    assert.equal(
      mayReorder(l('acd'), server('acd', { counted: 4, version })),
      'missing',
      String(version),
    )
  assert.equal(mayReorder(l('acd'), server('acd', { counted: -1 })), 'missing')
})
await t('a new order of too many songs for one request: never', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => String(i % 50))
  const has = (ids) => ({ ids, counted: ids.length, version: '0.66.0' })
  assert.equal(mayReorder(list(9900), has(list(9900))), null)
  assert.equal(mayReorder(list(9901), has(list(9901))), 'long')
})
const songs = (ids) => l(ids).map((id, n) => ({ id, n }))
const said = (list) => list?.map((x) => `${x.id}${x.n}`).join(' ')
await t('songs in the order of their ids, each one once', () => {
  assert.equal(said(inOrderOf(songs('abca'), l('caab'))), 'c2 a0 a3 b1')
  for (const other of ['abc', 'abcb', 'abcaa', 'abcd'])
    assert.equal(inOrderOf(songs('abca'), l(other)), null, other)
})

/** A server that answers when it is told to. */
function fake(ids) {
  const at = {
    ids: l(ids),
    hidden: 0,
    readonly: false,
    log: [],
    undone: [],
    hold: null,
    fail: null,
  }
  const answer = async (what) => {
    at.log.push(what)
    if (at.hold) await at.hold
    if (at.fail) throw at.fail
  }
  at.steps = {
    ask: async () => {
      await answer('ask')
      return {
        ids: at.ids,
        counted: at.ids.length + at.hidden,
        readonly: at.readonly,
        version: '0.66.0',
      }
    },
    write: async (next) => {
      await answer(`write ${next.join('')}`)
      at.ids = next
      return [...next]
    },
    undo: (back, why) =>
      at.undone.push(`${back.join('')} ${why.refused ?? why.failed.message}`),
  }
  return at
}
const gate = () => {
  let open
  const wait = new Promise((r) => (open = r))
  return { wait, open }
}
const settled = () => new Promise((r) => setTimeout(r, 5))
await t('one drag: asked, then written', async () => {
  const s = fake('abcd')
  await createOrders().order('p', l('abcd'), l('bcda'), s.steps)
  assert.deepEqual(
    [s.ids.join(''), s.log, s.undone],
    ['bcda', ['ask', 'write bcda'], []],
  )
})
await t(
  'quick drags: one after the other, only the last order counts',
  async () => {
    const s = fake('abcd')
    const o = createOrders()
    const g = gate()
    s.hold = g.wait
    const done = o.order('p', l('abcd'), l('bacd'), s.steps)
    o.order('p', l('bacd'), l('bcad'), s.steps)
    o.order('p', l('bcad'), l('bcda'), s.steps)
    await settled()
    assert.deepEqual(s.log, ['ask'])
    s.hold = null
    g.open()
    await done
    assert.deepEqual([s.ids.join(''), s.log], ['bcda', ['ask', 'write bcda']])
    // While the first is being written: a second question, a second order.
    const h = gate()
    const write = s.steps.write
    s.steps.write = async (next) => {
      s.steps.write = write
      const has = await write(next)
      await h.wait
      return has
    }
    s.log = []
    const again = o.order('p', l('bcda'), l('cbda'), {
      ...s.steps,
      write: (x) => s.steps.write(x),
    })
    await settled()
    o.order('p', l('cbda'), l('cdba'), s.steps)
    h.open()
    await again
    assert.deepEqual(
      [s.ids.join(''), s.log],
      ['cdba', ['ask', 'write cbda', 'ask', 'write cdba']],
    )
  },
)
await t('dragged back before it was written: nothing is written', async () => {
  const s = fake('abc')
  const o = createOrders()
  const g = gate()
  s.hold = g.wait
  const done = o.order('p', l('abc'), l('bac'), s.steps)
  o.order('p', l('bac'), l('abc'), s.steps)
  s.hold = null
  g.open()
  await done
  assert.deepEqual(
    [s.ids.join(''), s.log.filter((x) => x !== 'ask'), s.undone],
    ['abc', [], []],
  )
})
await t(
  'changed on the phone, a file missing, not ours: nothing is written, the old order comes back',
  async () => {
    for (const [change, why] of [
      [{ ids: l('acb') }, 'changed'],
      [{ hidden: 1 }, 'missing'],
      [{ readonly: true }, 'readonly'],
    ]) {
      const s = fake('abc')
      Object.assign(s, change)
      await createOrders().order('p', l('abc'), l('bca'), s.steps)
      assert.deepEqual([s.log, s.undone], [['ask'], [`abc ${why}`]])
    }
  },
)
await t('no answer: the last order that was right comes back', async () => {
  const s = fake('abc')
  const o = createOrders()
  s.fail = new Error('no answer')
  await o.order('p', l('abc'), l('bca'), s.steps)
  assert.deepEqual([s.ids.join(''), s.undone], ['abc', ['abc no answer']])
  // The first was written, the second wasn't.
  s.fail = null
  s.undone = []
  const { write } = s.steps
  let n = 0
  s.steps.write = async (x) => {
    if (n++) throw new Error('gone')
    const has = await write(x)
    o.order('p', l('bac'), l('cba'), s.steps)
    return has
  }
  await o.order('p', l('abc'), l('bac'), s.steps)
  assert.deepEqual([s.ids.join(''), s.undone], ['bac', ['bac gone']])
  // And it goes on afterwards.
  s.steps.write = write
  await o.order('p', l('bac'), l('abc'), s.steps)
  assert.equal(s.ids.join(''), 'abc')
})
await t(
  'the server has something else than was written: it is said',
  async () => {
    const s = fake('abc')
    s.steps.write = async () => l('bc')
    await createOrders().order('p', l('abc'), l('bca'), s.steps)
    assert.deepEqual(s.undone, ['abc changed'])
  },
)
await t(
  'read while an order is on its way: in the new order; another list stays as it is',
  async () => {
    const s = fake('abca')
    const o = createOrders()
    const g = gate()
    assert.equal(said(o.arrange('p', songs('abca'))), 'a0 b1 c2 a3')
    s.hold = g.wait
    const done = o.order('p', l('abca'), l('baca'), s.steps)
    o.order('p', l('baca'), l('caab'), s.steps)
    assert.equal(said(o.arrange('p', songs('abca'))), 'c2 a0 a3 b1')
    assert.equal(said(o.arrange('p', songs('baca'))), 'c2 a1 a3 b0')
    assert.equal(said(o.arrange('p', songs('bca'))), 'b0 c1 a2')
    assert.equal(said(o.arrange('q', songs('abca'))), 'a0 b1 c2 a3')
    assert.equal(o.saves('p'), 0)
    s.hold = null
    g.open()
    await done
    assert.equal(o.saves('p'), 1)
    assert.equal(said(o.arrange('p', songs('abca'))), 'a0 b1 c2 a3')
  },
)
await t(
  'changes to one playlist wait for each other, also after a failure',
  async () => {
    const o = createOrders()
    const g = gate()
    const log = []
    const work = (name, wait) => async () => {
      log.push(`${name} begins`)
      await wait
      log.push(`${name} ends`)
      if (name === 'a') throw new Error('a')
      return name
    }
    const a = o.inTurn('p', work('a', g.wait)).catch((e) => e.message)
    const b = o.inTurn('p', work('b'))
    const c = o.inTurn('q', work('c'))
    await settled()
    assert.deepEqual(log, ['a begins', 'c begins', 'c ends'])
    g.open()
    assert.deepEqual([await a, await b, await c], ['a', 'b', 'c'])
    assert.deepEqual(log.slice(3), ['a ends', 'b begins', 'b ends'])
  },
)
