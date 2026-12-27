const { app, BrowserWindow, ipcMain, screen, clipboard, Menu } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const hypr = require('./hypr.cjs')
const { openMini, TITLE } = require('./mini-window.cjs')
const { drawScale } = require('./x11.cjs')

const SIZE = { width: 340, height: 124 }
const MAIN_TITLE = 'Rimelight Mini Test'
const isHelper = process.argv.includes('--mini-helper')

if (isHelper) helper()
else program()

/** What this program was started with and a second one needs, too. */
const switches = () => process.argv.filter((a) => /^--(no-sandbox|disable-gpu)/.test(a))

// ---------------------------------------------------------------- the helper
function helper() {
  const tell = (name, value) => { if (process.connected) process.send({ name, value }) }
  process.on('disconnect', () => app.exit(0))
  app.whenReady().then(() => {
    let mini = null
    process.on('message', ({ name, value }) => {
      if (name === 'open') {
        const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
        mini = openMini({ kind: 'helper', bounds: corner(a), tell })
      } else if (name === 'pin') mini?.setPin(value)
      else if (name === 'close') app.exit(0)
    })
    tell('ready', { scale: screen.getPrimaryDisplay().scaleFactor })
  })
  app.on('window-all-closed', () => app.exit(0))
}
function corner(a) {
  return { ...SIZE, x: Math.round(a.x + a.width - SIZE.width - 12), y: Math.round(a.y + a.height - SIZE.height - 12) }
}

// --------------------------------------------------------------- the program
function program() {
  app.setPath('userData', path.join(app.getPath('appData'), 'Rimelight Mini Test'))
  if (!app.requestSingleInstanceLock()) { app.quit(); return }
  Menu.setApplicationMenu(null)
  const wayland = process.platform === 'linux' && !!process.env.WAYLAND_DISPLAY && process.env.XDG_SESSION_TYPE !== 'x11' &&
    !process.argv.includes('--ozone-platform=x11')
  const kind = process.platform === 'win32' ? 'windows' : hypr.active ? 'hyprland' : wayland ? 'helper' : 'x11'
  let main = null
  let mini = null // { close(), setPin(on) }
  let place = null // Hyprland: { address, workspace } of the parked window
  const events = []
  const note = (name, value) => {
    events.push(`${name}${value === undefined ? '' : ` ${JSON.stringify(value)}`}`)
    if (events.length > 200) events.shift()
    if (main && !main.isDestroyed()) main.webContents.send('main', 'event', { name, value })
  }

  async function minimizeMain() {
    if (kind !== 'hyprland') { main.minimize(); return }
    const w = await hypr.windowOf(MAIN_TITLE)
    if (!w) { note('main window not found in Hyprland'); main.hide(); return }
    place = { address: w.address, workspace: w.workspace.name }
    note('park', (await hypr.park(w.address)).trim())
    const now = await hypr.windowOf(MAIN_TITLE)
    note('parked on', now?.workspace?.name)
    // No answer isn't a no: only hide it when Hyprland says it is still there.
    if (now && now.workspace.name !== 'special:minimized') { place = null; main.hide(); note('hidden instead') }
  }
  async function mainBack(token) {
    if (place) {
      note('unpark', await hypr.unpark(place.address, place.workspace))
      note('back on', (await hypr.windowOf(MAIN_TITLE))?.workspace?.name)
      place = null
      return
    }
    if (token) {
      spawn(process.execPath, [...(app.isPackaged ? [] : [app.getAppPath()]), ...switches()],
        { stdio: 'ignore', env: { ...process.env, XDG_ACTIVATION_TOKEN: token } })
      return
    }
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
  }
  function back(token) {
    if (mini) mini.close()
    mainBack(token)
  }
  const fromMini = (name, value) => {
    if (name === 'back') back(value)
    else if (name === 'pin') { mini?.setPin(value) }
    if (name === 'closed') mini = null
    note(name, value)
  }

  async function open() {
    if (mini) return
    note('open', kind)
    if (kind === 'helper') {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-mini-'))
      const screens = screen.getAllDisplays().map((d) => d.bounds)
      const desktop = Math.max(...screens.map((b) => b.x + b.width)) - Math.min(...screens.map((b) => b.x))
      const scale = await drawScale(desktop).catch((e) => { note('no X11 size', e.message); return 1 })
      note('draws at', scale)
      const child = spawn(process.execPath, [
        ...(app.isPackaged ? [] : [app.getAppPath()]),
        '--mini-helper', '--ozone-platform=x11', `--user-data-dir=${dir}`,
        `--force-device-scale-factor=${scale}`,
        ...switches(),
      ], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: process.env })
      child.on('message', ({ name, value }) => {
        if (name === 'ready') child.send({ name: 'open' })
        fromMini(name, value)
      })
      child.on('exit', (code) => { mini = null; note('helper ended', code); fs.rmSync(dir, { recursive: true, force: true }) })
      const say = (name, value) => child.connected && child.send({ name, value })
      mini = { close: () => say('close'), setPin: (on) => say('pin', on) }
    } else {
      let bounds
      if (kind === 'hyprland') {
        const a = (await hypr.area()) || { x: 0, y: 0, ...screen.getPrimaryDisplay().workAreaSize }
        bounds = corner(a)
        note('screen', a)
        note('rule', (await hypr.rule(TITLE, { w: SIZE.width, h: SIZE.height, x: bounds.x, y: bounds.y, pin: true })).trim())
      } else bounds = corner(screen.getDisplayMatching(main.getBounds()).workArea)
      const m = openMini({ kind, bounds, tell: fromMini })
      mini = {
        close: () => m.win.isDestroyed() || m.win.close(),
        setPin: async (on) => {
          m.setPin(on)
          if (kind === 'hyprland') {
            const w = await hypr.windowOf(TITLE)
            if (w && w.pinned !== on) note('pin says', (await hypr.pin(w.address, on)).trim())
            note('pinned now', (await hypr.windowOf(TITLE))?.pinned)
          }
        },
      }
    }
    await new Promise((r) => setTimeout(r, 400))
    await minimizeMain()
    if (kind === 'hyprland') setTimeout(async () => {
      const w = await hypr.windowOf(TITLE)
      note('Hyprland sees', w && { at: w.at, size: w.size, floating: w.floating, pinned: w.pinned, workspace: w.workspace.name })
    }, 1200)
  }

  async function report(answers) {
    const d = screen.getAllDisplays().map((x) => `${x.size.width}x${x.size.height} at ${x.scaleFactor * 100} %, ${x.displayFrequency} Hz`)
    const lines = [
      `Rimelight Mini Test A, ${kind}`,
      `System: ${os.type()} ${os.release()} ${process.platform === 'linux' ? `${process.env.XDG_CURRENT_DESKTOP} ${process.env.XDG_SESSION_TYPE}` : ''}`,
      `Screens: ${d.join(' | ')}`,
    ]
    if (hypr.active) lines.push(`Hyprland: ${(await hypr.json('version'))?.version}, Lua: ${await hypr.speaksLua()}`)
    lines.push('', ...answers, '', 'What the program saw:', ...events.slice(-70))
    if (hypr.active) lines.push('', 'Hyprland:', ...hypr.log.filter((l) => !l.startsWith('j/')).slice(-30))
    return lines.join('\n')
  }

  ipcMain.handle('main', async (e, name, value) => {
    if (e.sender !== main?.webContents) return
    if (name === 'kind') return kind
    if (name === 'open') return open()
    if (name === 'open-later') { setTimeout(open, 5000); return }
    if (name === 'copy') { const t = await report(value); clipboard.writeText(t); return t }
  })
  app.on('second-instance', () => back())
  app.whenReady().then(() => {
    main = new BrowserWindow({
      title: MAIN_TITLE, width: 900, height: 860, minWidth: 340, minHeight: 300, backgroundColor: '#17131a', show: true,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true },
    })
    main.loadFile('main.html')
    main.on('close', () => mini?.close())
    // For the automatic check: do what a click does, print what is seen.
    if (process.env.MINI_TEST_AUTO) {
      main.webContents.once('did-finish-load', () => setTimeout(open, Number(process.env.MINI_TEST_AUTO)))
      setInterval(() => { while (events.length) console.log(`[seen] ${events.shift()}`) }, 100)
      process.on('SIGUSR2', () => back())
    }
  })
  app.on('window-all-closed', () => app.quit())
}
