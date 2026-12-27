// A few words of plain X11 that Electron doesn't offer; nothing to install.
//
// clickToken: GNOME lets a window come back from the dock only with proof of a real click
// in the same program's own (Wayland) window. The helper is an X11 program, so
// its click is passed on the X11 way ("startup notification"), and the program
// is started a second time with it: that start only hands the proof over.
// Tried on GNOME 50 and 51.
//
// showQuietly: GNOME announces a new window ("… is ready") when it appears
// without the keyboard behind the window that has it. A window that says it
// doesn't want the keyboard just then is shown on top without a word. Right
// after that it is a normal window again, kept out of Alt+Tab and the dock
// (Electron's skipTaskbar does nothing on Linux).
const net = require('node:net')
const fs = require('node:fs')
const os = require('node:os')

function cookie(display) {
  try {
    const b = fs.readFileSync(process.env.XAUTHORITY || `${os.homedir()}/.Xauthority`)
    let at = 0
    const field = () => {
      const length = b.readUInt16BE(at)
      const value = b.subarray(at + 2, at + 2 + length)
      at += 2 + length
      return value
    }
    while (at < b.length) {
      at += 2
      field()
      const number = field().toString()
      const name = field()
      const data = field()
      if (name.toString() === 'MIT-MAGIC-COOKIE-1' && (number === '' || number === display)) return [name, data]
    }
  } catch {}
  return [Buffer.alloc(0), Buffer.alloc(0)]
}
const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])

async function connect() {
  const display = /:(\d+)/.exec(process.env.DISPLAY || '')?.[1]
  if (!display) throw new Error('no X11 display')
  const c = net.connect(`/tmp/.X11-unix/X${display}`)
  let got = Buffer.alloc(0)
  let failed = null
  let wake = () => {}
  c.on('data', (d) => { got = Buffer.concat([got, d]); wake() })
  c.on('error', (e) => { failed = e; wake() })
  c.on('close', () => { failed ??= new Error('X11 closed'); wake() })
  c.setTimeout(1000, () => c.destroy())
  const need = async (n) => {
    while (got.length < n) {
      if (failed) throw failed
      await new Promise((r) => { wake = r })
    }
  }
  const [authName, authData] = cookie(display)
  const hello = Buffer.alloc(12)
  hello[0] = 0x6c
  hello.writeUInt16LE(11, 2)
  hello.writeUInt16LE(authName.length, 6)
  hello.writeUInt16LE(authData.length, 8)
  c.write(Buffer.concat([hello, pad(authName), pad(authData)]))
  await need(8)
  const length = 8 + got.readUInt16LE(6) * 4
  await need(length)
  if (got[0] !== 1) throw new Error('X11 refused')
  const setup = got.subarray(0, length)
  got = got.subarray(length)
  const own = setup.readUInt32LE(12)
  const at = 40 + Math.ceil(setup.readUInt16LE(24) / 4) * 4 + setup[29] * 8
  const root = setup.readUInt32LE(at)
  const width = setup.readUInt16LE(at + 20)
  const atom = async (text) => {
    const b = Buffer.alloc(8)
    b[0] = 16
    b.writeUInt16LE(2 + Math.ceil(text.length / 4), 2)
    b.writeUInt16LE(text.length, 4)
    c.write(Buffer.concat([b, pad(Buffer.from(text))]))
    for (;;) {
      await need(32)
      const answer = got.subarray(0, 32)
      got = got.subarray(32)
      if (answer[0] === 0) throw new Error(`X11 error ${answer[1]}`)
      if (answer[0] === 1) return answer.readUInt32LE(8)
    }
  }
  return {
    c, own, root, width, atom,
    /** Ends when everything sent before has arrived. */
    done: async () => { await atom('RIMELIGHT_DONE'); c.end() },
  }
}

/** A window that is never shown, only to send from. */
function createWindow(c, own, root) {
  const w = Buffer.alloc(36)
  w[0] = 1
  w.writeUInt16LE(9, 2)
  w.writeUInt32LE(own, 4)
  w.writeUInt32LE(root, 8)
  w.writeInt16LE(-100, 12)
  w.writeInt16LE(-100, 14)
  w.writeUInt16LE(1, 16)
  w.writeUInt16LE(1, 18)
  w.writeUInt32LE(0x200, 28)
  w.writeUInt32LE(1, 32)
  c.write(w)
}

/**
 * How large an X11 program has to draw. GNOME 46 enlarges X11 windows itself
 * at 125 to 200 %, GNOME 50 doesn't: asked, not guessed by version. desktop:
 * the width of all screens together in the desktop's own units.
 */
async function drawScale(desktop) {
  const { width, done } = await connect()
  await done()
  return Math.max(1, Math.round((width / desktop) * 4) / 4)
}

async function announce(id, name) {
  const { c, own, root, atom, done } = await connect()
  const begin = await atom('_NET_STARTUP_INFO_BEGIN')
  const more = await atom('_NET_STARTUP_INFO')
  createWindow(c, own, root)
  const text = Buffer.from(`new: ID="${id}" NAME="${name}" SCREEN=0\0`)
  for (let i = 0; i < text.length; i += 20) {
    const e = Buffer.alloc(44)
    e[0] = 25
    e.writeUInt16LE(11, 2)
    e.writeUInt32LE(root, 4)
    e.writeUInt32LE(0x400000, 8)
    e[12] = 33
    e[13] = 8
    e.writeUInt32LE(own, 16)
    e.writeUInt32LE(i ? more : begin, 20)
    text.copy(e, 24, i, Math.min(i + 20, text.length))
    c.write(e)
  }
  await done()
}

/** handle: win.getNativeWindowHandle(); show: puts the window on the screen. */
async function showQuietly(handle, show) {
  const { c, own, root, atom, done } = await connect()
  const win = handle.readUInt32LE(0)
  const property = async (window, name, type, values) => {
    const b = Buffer.alloc(24 + 4 * values.length)
    b[0] = 18
    b.writeUInt16LE(b.length / 4, 2)
    b.writeUInt32LE(window, 4)
    b.writeUInt32LE(await atom(name), 8)
    b.writeUInt32LE(await atom(type), 12)
    b[16] = 32
    b.writeUInt32LE(values.length, 20)
    values.forEach((v, i) => { b.writeUInt32LE(v >>> 0, 24 + 4 * i) })
    c.write(b)
  }
  const wantsKeyboard = async (yes) => {
    await property(win, 'WM_HINTS', 'WM_HINTS', [1, yes ? 1 : 0, 0, 0, 0, 0, 0, 0, 0])
    const words = ['WM_DELETE_WINDOW', '_NET_WM_PING', ...(yes ? ['WM_TAKE_FOCUS', '_NET_WM_SYNC_REQUEST'] : [])]
    const atoms = []
    for (const w of words) atoms.push(await atom(w))
    await property(win, 'WM_PROTOCOLS', 'ATOM', atoms)
  }
  // "The last time somebody used this window": now, kept on a window of ours,
  // because Chromium writes 0 ("never") on its own.
  createWindow(c, own, root)
  await property(own, '_NET_WM_USER_TIME', 'CARDINAL', [Number(process.hrtime.bigint() / 1000000n)])
  await property(win, '_NET_WM_USER_TIME_WINDOW', 'WINDOW', [own])
  await wantsKeyboard(false)
  await atom('RIMELIGHT_DONE')
  show()
  await new Promise((r) => setTimeout(r, 250))
  await wantsKeyboard(true)
  const e = Buffer.alloc(44)
  e[0] = 25
  e.writeUInt16LE(11, 2)
  e.writeUInt32LE(root, 4)
  e.writeUInt32LE(0x180000, 8)
  e[12] = 33
  e[13] = 32
  e.writeUInt32LE(win, 16)
  e.writeUInt32LE(await atom('_NET_WM_STATE'), 20)
  e.writeUInt32LE(1, 24) // add
  e.writeUInt32LE(await atom('_NET_WM_STATE_SKIP_TASKBAR'), 28)
  e.writeUInt32LE(await atom('_NET_WM_STATE_SKIP_PAGER'), 32)
  e.writeUInt32LE(1, 36)
  c.write(e)
  await done()
}

/** Right after a click in the helper: what the second start needs. */
async function clickToken() {
  const now = Math.floor(Number(process.hrtime.bigint() / 1000000n))
  const id = `rimelight/${process.pid}-${now}_TIME${now}`
  await announce(id, 'Rimelight')
  return id
}
module.exports = { clickToken, drawScale, showQuietly }
