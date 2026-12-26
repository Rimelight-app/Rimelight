// Runs the app the way a person does: nothing attached to its window. The test
// tool (Playwright) keeps a readable copy of every answer of the server, which
// costs memory and, for the 5 MB of a playlist with 10 000 songs, about 45 ms
// of the window's time. Here the main process is asked over its inspector.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { sleep } from './lib.mjs'

/** The app without a debugger on its window: { main(code), page(code), pids, close }. */
export async function plain(dir, userData, args = process.env.ARGS ?? '') {
  const child = spawn(
    path.join(dir, 'node_modules/electron/dist/electron'),
    ['--inspect=0', dir, '--no-sandbox', '--disable-gpu-sandbox', `--user-data-dir=${userData}`, ...args.split(' ').filter(Boolean)],
    { cwd: dir, env: { ...process.env, RIMELIGHT_E2E: '1' }, stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let text = ''
  let how = ''
  child.once('exit', (code, signal) => {
    how = ` (${signal ?? code}): ${text.slice(-600)}`
  })
  const address = await new Promise((done, fail) => {
    child.stderr.on('data', (d) => {
      text += d
      const m = text.match(/ws:\/\/\S+/)
      if (m) done(m[0])
    })
    child.once('exit', () => fail(new Error(`the app ended${how}`)))
  })
  const ws = new WebSocket(address)
  await new Promise((r, no) => {
    ws.onopen = r
    ws.onerror = () => no(new Error('no inspector'))
  })
  const waiting = new Map()
  let next = 1
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    waiting.get(m.id)?.(m)
    waiting.delete(m.id)
  }
  ws.onclose = async () => {
    await sleep(500)
    for (const tell of waiting.values()) tell({ error: { message: `the app is gone${how}` } })
    waiting.clear()
  }
  const main = (code) =>
    new Promise((done, fail) => {
      if (how) return fail(new Error(`the app is gone${how}`))
      const id = next++
      waiting.set(id, ({ result, error }) => {
        const wrong = error?.message ?? result?.exceptionDetails?.exception?.description ?? result?.exceptionDetails?.text
        if (wrong) fail(new Error(wrong))
        else done(result.result.value)
      })
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async () => { const { app, webContents, BrowserWindow } = process.getBuiltinModule('module').createRequire('/')('electron'); const page = webContents.getAllWebContents()[0]; ${code} })()`, awaitPromise: true, returnByValue: true } }))
    })
  // Asked in the middle of its start, Electron itself sometimes crashes (0.7.5,
  // too, with a cold file cache about every tenth time; never without the
  // inspector: 0 of 290 starts).
  await sleep(1500)
  const page = (code) => main(`return page.executeJavaScript(${JSON.stringify(`(async () => { ${code} })()`)})`)
  for (let i = 0; ; i++) {
    const up = await page("return document.readyState === 'complete' && Boolean(window.__cp)").catch(() => false)
    if (up) break
    if (how) throw new Error(`the app ended while it started${how}`)
    if (i > 100) throw new Error('the page does not come up')
    await sleep(200)
  }
  return {
    main,
    page,
    pids: () => main('return app.getAppMetrics().map((p) => ({ pid: p.pid, type: p.type }))'),
    close: async () => {
      const end = new Promise((r) => child.once('exit', r))
      const late = setTimeout(() => child.kill('SIGKILL'), 15_000)
      // Node waits with its end until the inspector has gone.
      main('setTimeout(() => app.quit(), 300)').catch(() => {})
      setTimeout(() => ws.close(), 150)
      await end
      clearTimeout(late)
      if (child.signalCode) console.log('WARNING  the app did not quit by itself and was ended')
    },
  }
}

/** MB of all processes and by kind (PSS: shared pages divided between them). */
export async function memory(s) {
  const out = { all: 0 }
  for (const { pid, type } of await s.pids()) {
    try {
      const mb = Number(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)[1]) / 1024
      out[type] = (out[type] ?? 0) + mb
      out.all += mb
    } catch {}
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(v)]))
}

const WHEEL = `const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const wheel = async (px) => {
    const v = document.querySelector('#main-scroll-area #scroll-viewport')
    for (let i = 0; i < px / 600; i++) { v.scrollTop += 600; await wait(40) }
  }`
/**
 * The way of "Memory while browsing": twice through Albums, 40 albums, 20
 * artists, Songs and Home, with a look every 2 s. One look says little: the
 * script engine tidies up when it likes. `seen` is sorted by size.
 */
export async function browse(s, albums, artists) {
  const seen = []
  let on = true
  let hidden = 0
  const watch = (async () => {
    while (on) {
      seen.push(await memory(s))
      // A window on another workspace isn't drawn and needs less.
      if ((await s.page('let n = 0; let go = true; const f = () => { n++; if (go) requestAnimationFrame(f) }; requestAnimationFrame(f); await new Promise((r) => setTimeout(r, 400)); go = false; return n').catch(() => 0)) < 4) hidden++
      await sleep(2000)
    }
  })()
  for (let round = 0; round < 2; round++)
    await s.page(`${WHEEL}
      const go = async (hash, ms) => { location.hash = hash; await wait(ms) }
      await go('/library/albums', 2000); await wheel(60000); await wait(1500)
      for (const id of ${JSON.stringify(albums)}) await go('/library/albums/' + id, 700)
      for (const id of ${JSON.stringify(artists)}) await go('/library/artists/' + id, 700)
      await go('/library/songs', 1500); await wheel(20000); await go('/', 2500)`)
  on = false
  await watch
  seen.sort((a, b) => a.all - b.all)
  return { seen, hidden }
}
