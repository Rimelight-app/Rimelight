import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'

/**
 * A few words of X11 that Electron doesn't offer (0.8.1), spoken directly to
 * the X server or XWayland; nothing has to be installed. Tried on GNOME 46,
 * 50 and 51 (tools/dev-rig/gnome).
 *
 *  - clickToken: GNOME gives a minimized window back only with proof of a
 *    click. An X11 program (the mini player's helper) passes its click on as
 *    a "startup notification"; Wayland takes that for a token.
 *  - drawScale: how large an X11 program has to draw. GNOME 46 enlarges X11
 *    windows by itself at 125 to 200 %, GNOME 50 doesn't.
 *  - showQuietly: GNOME announces a window that opens without the keyboard
 *    ("… is ready"), unless it says that it doesn't want the keyboard just
 *    then. Also keeps it out of Alt+Tab and the dock: Electron's skipTaskbar
 *    does nothing on Linux.
 */

type Connection = {
  own: number
  root: number
  width: number
  atom: (text: string) => Promise<number>
  send: (b: Buffer) => void
  /** Everything sent before has arrived; the connection ends. */
  done: () => Promise<void>
}

const PATIENCE_MS = 1500

/** The X server's password for this session, if it has one. */
function cookie(display: string): [Buffer, Buffer] {
  try {
    const b = fs.readFileSync(
      process.env.XAUTHORITY || `${os.homedir()}/.Xauthority`,
    )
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
      if (
        name.toString() === 'MIT-MAGIC-COOKIE-1' &&
        (number === '' || number === display)
      )
        return [name, data]
    }
  } catch {
    // No file: the server lets this user in without.
  }
  return [Buffer.alloc(0), Buffer.alloc(0)]
}

const pad = (b: Buffer) =>
  Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])

async function connect(): Promise<Connection> {
  const display = /:(\d+)/.exec(process.env.DISPLAY ?? '')?.[1]
  if (!display) throw new Error('no X11 display')
  const c = net.connect(`/tmp/.X11-unix/X${display}`)
  let got = Buffer.alloc(0)
  let failed: Error | null = null
  let wake = () => {}
  c.on('data', (d: Buffer) => {
    got = Buffer.concat([got, d])
    wake()
  })
  c.on('error', (e) => {
    failed = e
    wake()
  })
  c.on('close', () => {
    failed ??= new Error('X11 closed')
    wake()
  })
  c.setTimeout(PATIENCE_MS, () => c.destroy())
  const need = async (n: number) => {
    while (got.length < n) {
      if (failed) throw failed
      await new Promise<void>((r) => {
        wake = r
      })
    }
  }

  const [authName, authData] = cookie(display)
  const hello = Buffer.alloc(12)
  hello[0] = 0x6c // numbers: the small end first
  hello.writeUInt16LE(11, 2)
  hello.writeUInt16LE(authName.length, 6)
  hello.writeUInt16LE(authData.length, 8)
  c.write(Buffer.concat([hello, pad(authName), pad(authData)]))
  await need(8)
  const length = 8 + got.readUInt16LE(6) * 4
  await need(length)
  if (got[0] !== 1) {
    c.destroy()
    throw new Error('X11 refused')
  }
  const setup = got.subarray(0, length)
  got = got.subarray(length)
  const at =
    40 + Math.ceil(setup.readUInt16LE(24) / 4) * 4 + (setup[29] ?? 0) * 8

  const atom = async (text: string) => {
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
    own: setup.readUInt32LE(12),
    root: setup.readUInt32LE(at),
    width: setup.readUInt16LE(at + 20),
    atom,
    send: (b) => c.write(b),
    done: async () => {
      await atom('RIMELIGHT_DONE')
      c.end()
    },
  }
}

/** A window that is never shown, only to send from. */
function ownWindow({ send, own, root }: Connection) {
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
  send(w)
}

/** A message to the desktop: `body` is its 20 bytes. */
function toDesktop(
  { send, root }: Connection,
  window: number,
  type: number,
  size: 8 | 32,
  mask: number,
  body: Buffer,
) {
  const e = Buffer.alloc(44)
  e[0] = 25
  e.writeUInt16LE(11, 2)
  e.writeUInt32LE(root, 4)
  e.writeUInt32LE(mask, 8)
  e[12] = 33
  e[13] = size
  e.writeUInt32LE(window, 16)
  e.writeUInt32LE(type, 20)
  body.copy(e, 24)
  send(e)
}

const clock = () => Number(process.hrtime.bigint() / 1_000_000n)

/** Right after a click: what a second start needs (XDG_ACTIVATION_TOKEN). */
export async function clickToken() {
  const now = clock()
  const id = `rimelight/${process.pid}-${now}_TIME${now}`
  const x = await connect()
  const begin = await x.atom('_NET_STARTUP_INFO_BEGIN')
  const more = await x.atom('_NET_STARTUP_INFO')
  ownWindow(x)
  const text = Buffer.from(`new: ID="${id}" NAME="Rimelight" SCREEN=0\0`)
  for (let i = 0; i < text.length; i += 20) {
    const part = Buffer.alloc(20)
    text.copy(part, 0, i, Math.min(i + 20, text.length))
    toDesktop(x, x.own, i ? more : begin, 8, 0x400000, part)
  }
  await x.done()
  return id
}

/** `desktop`: the width of all screens together in the desktop's own units. */
export async function drawScale(desktop: number) {
  const x = await connect()
  await x.done()
  return Math.max(1, Math.round((x.width / desktop) * 4) / 4)
}

/**
 * `handle`: win.getNativeWindowHandle(); `show` puts it on the screen;
 * `colour` ("#rrggbb") is what the X server fills it with until the first
 * picture is there. That was white, for one frame.
 */
export async function showQuietly(
  handle: Buffer,
  colour: string,
  show: () => void,
) {
  const x = await connect()
  const win = handle.readUInt32LE(0)
  const rgb = Number.parseInt(colour.slice(1, 7), 16)
  if (Number.isFinite(rgb)) {
    const b = Buffer.alloc(16)
    b[0] = 2
    b.writeUInt16LE(4, 2)
    b.writeUInt32LE(win, 4)
    b.writeUInt32LE(2, 8)
    b.writeUInt32LE((0xff000000 | rgb) >>> 0, 12)
    x.send(b)
  }
  const property = async (
    window: number,
    name: string,
    type: string,
    values: number[],
  ) => {
    const b = Buffer.alloc(24 + 4 * values.length)
    b[0] = 18
    b.writeUInt16LE(b.length / 4, 2)
    b.writeUInt32LE(window, 4)
    b.writeUInt32LE(await x.atom(name), 8)
    b.writeUInt32LE(await x.atom(type), 12)
    b[16] = 32
    b.writeUInt32LE(values.length, 20)
    values.forEach((v, i) => {
      b.writeUInt32LE(v >>> 0, 24 + 4 * i)
    })
    x.send(b)
  }
  const wantsKeyboard = async (yes: boolean) => {
    await property(win, 'WM_HINTS', 'WM_HINTS', [
      1,
      yes ? 1 : 0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ])
    const words = [
      'WM_DELETE_WINDOW',
      '_NET_WM_PING',
      ...(yes ? ['WM_TAKE_FOCUS', '_NET_WM_SYNC_REQUEST'] : []),
    ]
    const atoms: number[] = []
    for (const w of words) atoms.push(await x.atom(w))
    await property(win, 'WM_PROTOCOLS', 'ATOM', atoms)
  }

  // "Last used": now, kept on a window of ours, because Chromium says "never"
  // on its own for a window that opens without the keyboard.
  ownWindow(x)
  await property(x.own, '_NET_WM_USER_TIME', 'CARDINAL', [clock()])
  await property(win, '_NET_WM_USER_TIME_WINDOW', 'WINDOW', [x.own])
  await wantsKeyboard(false)
  await x.atom('RIMELIGHT_DONE')
  show()
  await new Promise((r) => setTimeout(r, 250))
  await wantsKeyboard(true)
  const states = Buffer.alloc(20)
  states.writeUInt32LE(1, 0) // add
  states.writeUInt32LE(await x.atom('_NET_WM_STATE_SKIP_TASKBAR'), 4)
  states.writeUInt32LE(await x.atom('_NET_WM_STATE_SKIP_PAGER'), 8)
  states.writeUInt32LE(1, 12)
  toDesktop(x, win, await x.atom('_NET_WM_STATE'), 32, 0x180000, states)
  await x.done()
}
