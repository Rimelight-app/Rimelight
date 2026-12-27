// The mini player on a real Windows (0.8.1), in the installed program and with
// a real pointer: on top, also of a fullscreen app; dragged, snapped, resized;
// the wheel; back. check.mjs calls it.
import { spawn } from 'node:child_process'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { shown } from '../lib/mini.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TITLE = 'Rimelight Mini Player'
const OTHER = 'Fullscreen app'

function pointer() {
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'pointer.ps1')], { stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = []
  const ready = new Promise((r) => waiting.push(r))
  readline.createInterface({ input: child.stdout }).on('line', (line) => waiting.shift()?.(JSON.parse(line)))
  const ask = async (line) => {
    await ready
    const answer = await new Promise((r) => {
      waiting.push(r)
      child.stdin.write(`${line}\n`)
    })
    if (answer?.error) throw new Error(answer.error)
    return answer
  }
  return { ask, end: () => child.stdin.end() }
}

export async function checkMini({ s, check, until, desktop, act, now }) {
  const { ask, end } = pointer()
  const mini = () => ask(`window ${TITLE}`)
  const drag = async (from, to, steps = 60) => {
    await ask(`move ${from.join(' ')}`)
    await sleep(200)
    await ask('down')
    await ask(`path ${[...from, ...to, steps].join(' ')}`)
    await sleep(80)
    await ask('up')
    await sleep(500)
  }
  const near = (a, b, by = 1) => Math.abs(a - b) <= by
  const open = async () => {
    await s.win.evaluate(() => document.querySelector('[data-testid=player-mini-button]').click())
    const w = await until(mini, 15_000)
    await sleep(1200)
    return w && mini()
  }
  const show = `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = '${OTHER}'; $f.FormBorderStyle = 'None'; $f.WindowState = 'Maximized'; $f.BackColor = 'SteelBlue'; $f.Add_Shown({ $f.Activate() }); [Windows.Forms.Application]::Run($f)`
  let other = null
  try {
    await act(s.win, 'setPlayingState', true)
    const title = await s.win.title()
    other = spawn('powershell', ['-NoProfile', '-Command', show], { stdio: 'ignore' })
    await until(() => ask(`window ${OTHER}`), 20_000)
    await sleep(1000)
    await ask('move 700 400')
    await ask('down')
    await ask('up')
    await sleep(500)
    const area = await ask('screen')
    let w = await open()
    check('mini player: it opens', Boolean(w))
    if (!w) return
    const full = await ask(`window ${OTHER}`)
    check('mini player: on top, also of a fullscreen app', w.top && w.z < full.z, JSON.stringify([w, full]))
    check('mini player: that app keeps the keyboard', (await ask('foreground')) === OTHER, await ask('foreground'))
    check('mini player: Rimelight is minimized', (await until(async () => (await ask(`window ${title}`))?.minimized, 5000)) === true, title)
    const page = s.app.windows().find((x) => /mini\.html/.test(x.url()))
    // Windows draws a line of its own around it, 1 px at each side.
    const inside = await page.evaluate(() => [innerWidth, innerHeight])
    check('mini player: 340x124 at the bottom right', inside[0] === 340 && inside[1] === 124 && near(w.width, 340, 2) && near(w.height, 124, 2) && near(w.x + w.width, area.x + area.width - 12, 2) && near(w.y + w.height, area.y + area.height - 12, 2), JSON.stringify([w, area, inside]))
    const says = await until(async () => {
      const x = await shown(page)
      return x.covers > 0 && x
    }, 8000)
    const app = await s.win.evaluate(() => window.__cp.player.getState().songlist.currentSong.title)
    check('mini player: it shows the song', says?.title === app, JSON.stringify(says))
    desktop('mini-open')

    await drag([w.x + 60, w.y + 50], [w.x + 60 - 300, w.y + 50 - 240])
    let n = await mini()
    check('mini player: a drag follows the pointer and keeps the size', near(n.x, w.x - 300) && near(n.y, w.y - 240) && n.width === w.width && n.height === w.height, JSON.stringify([w, n]))
    await drag([n.x + 60, n.y + 50], [area.x + 80, area.y + 68])
    n = await mini()
    check('mini player: it snaps to 12 px', near(n.x, area.x + 12) && near(n.y, area.y + 12), JSON.stringify(n))
    await act(s.win, 'setVolume', 60)
    await ask(`move ${n.x + 60} ${n.y + 50}`)
    await sleep(200)
    await ask('wheel -120')
    check('mini player: the wheel', (await until(async () => (await now(s.win)).volume < 60, 5000)) === true, `${(await now(s.win)).volume}`)
    // Windows' grab area begins at the visible edge.
    await drag([n.x + n.width + 3, n.y + n.height + 3], [n.x + n.width + 163, n.y + n.height + 123], 30)
    const large = await mini()
    check('mini player: resized at the corner by 160x120', near(large.width, n.width + 160, 3) && near(large.height, n.height + 120, 3) && large.x === n.x && large.y === n.y, JSON.stringify([n, large]))
    await s.win.evaluate(() => window.__cp.theme.getState().setTheme('liquid-glass'))
    await sleep(900)
    desktop('mini-large-liquid')
    await s.win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
    await ask(`move ${large.x + 60} ${large.y + 60}`)
    await sleep(200)
    for (let i = 0; i < 2; i++) {
      await ask('down')
      await ask('up')
      await sleep(60)
    }
    const back = await until(async () => {
      const m = await ask(`window ${await s.win.title()}`)
      return !(await mini()) && m && !m.minimized && m.focus
    }, 8000)
    check('mini player: a double click on the cover, and Rimelight is back with the keyboard', Boolean(back), await ask('foreground'))
    w = await open()
    check('mini player: it opens where it was, as large as it was', Boolean(w) && near(w.x, large.x) && near(w.y, large.y) && near(w.width, large.width) && near(w.height, large.height), JSON.stringify([large, w]))
    await s.win.evaluate(() => window.api.mini.reset())
    await sleep(500)
    await s.win.evaluate(() => window.api.mini.toggle())
    check('mini player: closed from Rimelight', (await until(async () => !(await mini()), 8000)) === true)
    desktop('mini-gone')
  } finally {
    other?.kill()
    end()
  }
}
