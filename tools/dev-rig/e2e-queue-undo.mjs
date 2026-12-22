// Removing one song from the queue and taking it back (0.7.5), with the real
// buttons and keys. A B A C with the second A playing: one row goes, Undo puts
// it back, playback goes on untouched. Also shuffle, reorder, the playing
// copy, the last song, expiry, another removal, a restart.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-queue-undo.mjs
//   SHOTS=<dir> saves the message in both themes.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const SHOTS = process.env.SHOTS
const found = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const [A, B, C, D] = found
const userData = path.join(RIG, 'userdata-queue-undo')
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
let s = await launch({ size: [1280, 800], userData, fresh: true })
const name = { [A.id]: 'A', [B.id]: 'B', [C.id]: 'C', [D.id]: 'D' }
const read = () =>
  s.win.evaluate((n) => {
    const { songlist: l, playerState: p, playerProgress } = window.__cp.player.getState()
    const str = (x) => x.map((e) => n[e.id]).join('')
    const el = window.__cp.htmlElement?.()
    return {
      queue: str(l.currentList),
      original: str(l.originalList),
      index: l.currentSongIndex,
      playing: p.isPlaying,
      progress: playerProgress.progress,
      time: el?.element?.currentTime ?? null,
      keys: new Set(l.currentList.map((e) => e.queueKey)).size,
      rows: [...document.querySelectorAll('aside [data-row-index]')].map((r) => r.dataset.state === 'active' ? '1' : '0').join(''),
      pill: document.querySelector('[data-testid=undo-pill]')?.textContent ?? null,
      focus: document.activeElement?.closest('[data-row-index]')?.dataset.rowIndex ?? document.activeElement?.dataset?.testid ?? document.activeElement?.tagName,
      drawer: p.mainDrawerState,
    }
  }, name)
const play = (list, index, on = true) =>
  s.win.evaluate(
    ([l, i, p]) => {
      const a = window.__cp.player.getState().actions
      a.clearPlayerState()
      a.setSongList(l, i)
      a.setPlayingState(p)
      a.setQueueState(true)
      a.setMainDrawerState(true)
    },
    [list.map((x) => ({ ...x })), index, on],
  )
const row = (i) => s.win.locator(`aside [data-row-index="${i}"]`)
const remove = async (i) => {
  await row(i).hover()
  await row(i).getByTestId('queue-remove').click()
}
const undo = () => s.win.getByTestId('undo-remove').click()
try {
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await play([A, B, A, C], 2)
  await sleep(2500)
  let q = await read()
  assert.equal(q.queue, 'ABAC')
  check('only the playing copy is marked', q.rows === '0010', q.rows)
  await remove(0)
  await sleep(250)
  q = await read()
  check('removing the first A leaves the second one playing', q.queue === 'BAC' && q.original === 'BAC' && q.index === 1 && q.playing, JSON.stringify(q))
  check('one message, with Undo', /Removed from queue/.test(q.pill ?? '') && /Undo/.test(q.pill))
  const t1 = q.progress
  await undo()
  await sleep(1300)
  q = await read()
  check('Undo: the exact order, the same copy still playing, the time goes on', q.queue === 'ABAC' && q.original === 'ABAC' && q.index === 2 && q.playing && q.progress >= t1 && q.rows === '0010' && !q.pill, JSON.stringify(q))
  check('the keyboard is on the row that came back', q.focus === '0', q.focus)

  // Keyboard only: arrows, Delete, Tab to Undo.
  await s.win.keyboard.press('ArrowDown')
  await sleep(120)
  await s.win.keyboard.press('Delete')
  await sleep(250)
  q = await read()
  check('Delete removes the focused row, focus stays in the list', q.queue === 'AAC' && q.focus === '1', JSON.stringify(q))
  await undo()
  await sleep(250)
  check('… and back', (await read()).queue === 'ABAC')

  // Paused stays paused.
  await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  await remove(0)
  await undo()
  await sleep(400)
  q = await read()
  check('paused stays paused', !q.playing && q.queue === 'ABAC')
  await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(true))

  // Reorder and shuffle.
  await s.win.evaluate(() => window.__cp.player.getState().actions.moveInQueue(3, 0))
  await sleep(250)
  q = await read()
  assert.equal(q.queue, 'CABA')
  await remove(2)
  await sleep(200)
  q = await read()
  check('after a move: exactly B goes', q.queue === 'CAA' && q.index === 2, JSON.stringify(q))
  await s.win.evaluate(() => window.__cp.player.getState().actions.moveInQueue(0, 1))
  await sleep(250)
  check('another edit ends the offer', (await read()).pill === null)
  await play([A, B, A, C, D], 0)
  await sleep(900)
  await s.win.evaluate(() => window.__cp.player.getState().actions.toggleShuffle())
  await sleep(300)
  const before = await read()
  const at = [...before.queue].lastIndexOf('A')
  await remove(at)
  await sleep(200)
  q = await read()
  check('shuffled: one A goes from both orders', q.queue.length === 4 && q.original.length === 4 && [...q.queue].filter((x) => x === 'A').length === 1 && [...q.original].filter((x) => x === 'A').length === 1, JSON.stringify(q))
  await undo()
  await sleep(300)
  q = await read()
  check('shuffled: both orders as they were', q.queue === before.queue && q.original === 'ABACD' && q.index === before.index, `${before.queue} → ${q.queue}, ${q.original}`)
  await s.win.evaluate(() => window.__cp.player.getState().actions.toggleShuffle())
  await sleep(300)
  q = await read()
  check('shuffle off: the original order', q.queue === 'ABACD' && q.keys === 5, JSON.stringify(q))

  // The playing copy; playback moves on, Undo doesn't take it back.
  await play([A, B, A, C], 2)
  await sleep(1200)
  await remove(2)
  await sleep(700)
  q = await read()
  check('removing the playing copy: C goes on', q.queue === 'ABC' && q.index === 2 && q.playing, JSON.stringify(q))
  await undo()
  await sleep(300)
  q = await read()
  check('Undo: A is back, C still playing', q.queue === 'ABAC' && q.index === 3 && q.playing, JSON.stringify(q))
  // The playing last song.
  await remove(3)
  await sleep(500)
  q = await read()
  check('the playing last song: no other song starts by itself', q.queue === 'ABA' && !q.playing && q.index === 2, JSON.stringify(q))
  // The only song.
  await play([A], 0)
  await sleep(1000)
  await remove(0)
  await sleep(700)
  q = await read()
  check('the only song: empty, silent, Undo offered', q.queue === '' && !q.playing && /Undo/.test(q.pill ?? ''), JSON.stringify(q))
  await undo()
  await sleep(700)
  q = await read()
  check('… back, paused', q.queue === 'A' && !q.playing && q.index === 0, JSON.stringify(q))
  // Emptied, then something else was played.
  await play([A], 0)
  await sleep(500)
  await remove(0)
  await sleep(200)
  await play([B, C], 0)
  await sleep(300)
  check('a new queue ends the offer', (await read()).pill === null)

  // A newer removal replaces the older; time stops while pointed at.
  await play([A, B, C, D], 0)
  await sleep(700)
  await remove(3)
  await remove(2)
  await sleep(250)
  check('one message at a time', (await s.win.getByTestId('undo-pill').count()) === 1)
  await undo()
  await sleep(250)
  check('Undo takes back the last one only', (await read()).queue === 'ABC')
  await remove(2)
  await s.win.getByTestId('undo-pill').hover()
  await sleep(8600)
  check('it waits while the pointer is on it', (await read()).pill !== null)
  await s.win.mouse.move(400, 300)
  await sleep(8600)
  check('… and goes 8 s after', (await read()).pill === null)
  await remove(1)
  await s.win.getByTestId('undo-remove').focus()
  await s.win.keyboard.press('Escape')
  await sleep(200)
  q = await read()
  check('Escape dismisses the message only', q.pill === null && q.drawer, JSON.stringify(q))
  // Another account.
  await play([A, B, C], 0)
  await sleep(500)
  await remove(2)
  await s.win.evaluate(() => {
    window.__cp.app.setState((x) => {
      x.data.username = 'someone-else'
    })
    window.__cp.app.setState((x) => {
      x.data.username = 'admin'
    })
  })
  await sleep(200)
  check('another account ends the offer', (await read()).pill === null)

  if (SHOTS)
    for (const theme of ['glass', 'liquid-glass']) {
      await s.win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
      await play([A, B, A, C], 2, false)
      await sleep(1500)
      await remove(0)
      await row(1).hover()
      await sleep(500)
      await s.win.screenshot({ path: path.join(SHOTS, `undo-${theme}.png`) })
      await undo()
      await sleep(400)
    }

  // A restart keeps the queue as it was left; the offer is gone.
  await play([A, B, A, C], 2, false)
  await sleep(800)
  await remove(0)
  await sleep(1200)
  await s.close()
  s = await launch({ size: [1280, 800], userData, fresh: false })
  await sleep(1500)
  q = await read()
  check('after a restart: the queue as it was left, no offer', q.queue === 'BAC' && q.index === 1 && q.pill === null && q.keys === 3, JSON.stringify(q))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
