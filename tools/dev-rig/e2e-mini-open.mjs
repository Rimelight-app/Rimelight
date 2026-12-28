// The mini player comes as fast every time (0.8.1). Its page said "drawn"
// with the next frame, but a window that isn't on the screen yet may get one
// frame a second: every third opening took over a second.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-mini-open.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'
import { miniWindow, openMini, until } from './lib/mini.mjs'

const N = Number(process.env.N ?? 24)
const songs = (await api('search3', { query: '', songCount: 40, albumCount: 0, artistCount: 0 })).searchResult3.song
const s = await launch({ userData: path.join(RIG, 'userdata-mini-open'), fresh: true, size: [1300, 820] })
await s.win.evaluate((l) => {
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 0)
  a.setPlayingState(true)
}, songs)
await sleep(8000)
await s.app.evaluate(({ app }) => {
  app.on('browser-window-created', (_, w) =>
    w.once('show', () => {
      globalThis.__shown = Date.now()
    }),
  )
})
const took = []
for (let i = 0; i < N; i++) {
  let from = 0
  const mini = await openMini(s, async () => {
    from = await s.win.evaluate(() => {
      window.api.mini.toggle()
      return Date.now()
    })
  })
  took.push((await s.app.evaluate(() => globalThis.__shown)) - from)
  await sleep(900)
  await s.win.evaluate(() => window.api.mini.toggle())
  await until(() => mini.isClosed())
  await until(async () => !(await miniWindow(s)))
  await sleep(900)
}
await s.close()
const usual = [...took].sort((a, b) => a - b)[N >> 2]
const slow = took.filter((t) => t > usual + 700).length
console.log(`${slow <= 1 ? 'PASS' : 'FAIL'}  ${N} openings, usually ${usual} ms, ${slow} of them much slower  (${took.join(' ')})`)
process.exit(slow <= 1 ? 0 : 1)
