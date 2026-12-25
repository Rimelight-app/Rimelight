// Memory after much browsing, with no test tool attached to the window (0.8.0).
//
// The other scripts drive the window with Playwright. That keeps a copy of
// every answer of the server inside the window (up to 100 MB): after the
// library's first read about 70 MB that the app itself doesn't use. Here only
// the main process is reached, by Node's own inspector, and the page is driven
// by webContents.executeJavaScript.
//
// The way is the one of the target "Memory after much browsing". Per build,
// with a profile that was signed in before:
//   first    the library is read in this run (0.7.5 has none: the same)
//   again    it is there already
// PSS by process, MB: shared pages are divided between the processes. "While
// browsing" is the median and the highest of one look every 2 s; a single look
// says little, because the script engine tidies up when it likes (0.7.5: 563
// and 797 at the same place in two runs).
//
// Usage: BUILDS="0.7.5=<folder> new=<folder>" node perf/memory.mjs
//   THEME, RUNS (default 1), KINDS="first again", OUT=<file.json>, ARGS (for Electron)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep, TILED, WIDTH, HEIGHT } from './lib.mjs'

const BUILDS = (process.env.BUILDS ?? '').split(/\s+/).filter(Boolean).map((b) => b.split('='))
if (!BUILDS.length) throw new Error('BUILDS="0.7.5=<folder> new=<folder>"')
const THEME = process.env.THEME ?? 'liquid-glass'
const KINDS = (process.env.KINDS ?? 'first again').split(' ')

/** The app without a debugger on its window: { main(code), page(code), pids, close }. */
export async function plain(dir, userData) {
  const child = spawn(
    path.join(dir, 'node_modules/electron/dist/electron'),
    ['--inspect=0', dir, '--no-sandbox', '--disable-gpu-sandbox', `--user-data-dir=${userData}`, ...(process.env.ARGS ?? '').split(' ').filter(Boolean)],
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
      const id = next++
      waiting.set(id, ({ result, error }) => {
        const wrong = error?.message ?? result?.exceptionDetails?.exception?.description ?? result?.exceptionDetails?.text
        if (wrong) fail(new Error(wrong))
        else done(result.result.value)
      })
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async () => { const { app, webContents, BrowserWindow } = process.getBuiltinModule('module').createRequire('/')('electron'); const page = webContents.getAllWebContents()[0]; ${code} })()`, awaitPromise: true, returnByValue: true } }))
    })
  const page = (code) => main(`return page.executeJavaScript(${JSON.stringify(`(async () => { ${code} })()`)})`)
  for (let i = 0; ; i++) {
    const up = await page("return document.readyState === 'complete' && Boolean(window.__cp)").catch(() => false)
    if (up) break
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

async function memory(s) {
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
const some = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 60, offset: 300 })).albumList2.album
const artists = [...new Set(some.map((a) => a.artistId))].slice(0, 20)

const report = []
console.log('| Build | Library | When | all, MB | window | main | graphics | other |\n|---|---|---|---|---|---|---|---|')
for (let run = 0; run < Number(process.env.RUNS ?? 1); run++)
  for (const kind of KINDS)
    for (const [name, dir] of BUILDS) {
      const userData = path.join(RIG, `userdata-memory-${name}`)
      // Signed in once, with the usual tool; its window is gone afterwards.
      if (!fs.existsSync(path.join(userData, 'signed-in'))) {
        process.env.ELECTRON_BIN = path.join(dir, 'node_modules/electron/dist/electron')
        const s = await launch({ appDir: dir, userData, fresh: true })
        await s.win.evaluate((t) => {
          window.__cp.app.getState().update.setOpenDialog(false)
          window.__cp.theme.getState().setTheme(t)
        }, THEME)
        await sleep(3000)
        await s.close()
        fs.writeFileSync(path.join(userData, 'signed-in'), '')
      }
      if (kind === 'first') fs.rmSync(path.join(userData, 'library'), { recursive: true, force: true })
      const s = await plain(dir, userData)
      await s.main(`const w = BrowserWindow.fromWebContents(page); if (!w.isVisible()) w.show(); ${TILED ? '' : `w.setSize(${WIDTH}, ${HEIGHT})`}`)
      await s.page(`window.__cp.app.getState().update.setOpenDialog(false); window.__cp.theme.getState().setTheme('${THEME}')
        for (let i = 0; i < 1200; i++) {
          const x = window.__cp.library?.store.getState()
          if (!x || x.account === null || x.progress.kind === 'failed' || (x.state?.checkedAt > 0 && x.progress.kind === 'idle')) return
          await new Promise((r) => setTimeout(r, 100))
        }`)
      const note = async (when, m) => {
        m ??= await memory(s)
        report.push({ build: name, library: kind, when, ...m })
        console.log(`| ${name} | ${kind} | ${when} | ${m.all} | ${m.Tab} | ${m.Browser} | ${m.GPU} | ${m.all - m.Tab - m.Browser - m.GPU} |`)
        if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(report, null, 1))
      }
      await sleep(10_000)
      await note('after the start')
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
          for (const id of ${JSON.stringify(some.slice(0, 40).map((a) => a.id))}) await go('/library/albums/' + id, 700)
          for (const id of ${JSON.stringify(artists)}) await go('/library/artists/' + id, 700)
          await go('/library/songs', 1500); await wheel(20000); await go('/', 2500)`)
      on = false
      await watch
      if (hidden > 2) console.log(`WARNING  ${name}, ${kind}: the window wasn't drawn ${hidden} of ${seen.length} times. These rows don't count.`)
      const by = seen.sort((a, b) => a.all - b.all)
      await note('while browsing, median', by[by.length >> 1])
      await note('while browsing, highest', by.at(-1))
      await sleep(60_000)
      await note('a minute later')
      await s.close()
    }
