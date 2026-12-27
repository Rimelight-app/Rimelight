// A real GNOME Shell from the inside (gnome/run.sh): its windows, a mouse and
// a keyboard of its own, the scale of the screen, pictures.
import { spawn } from 'node:child_process'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const child = spawn('python3', ['-u', path.join(here, 'shell.py')], {
  stdio: ['pipe', 'pipe', 'inherit'],
})
const waiting = []
readline
  .createInterface({ input: child.stdout })
  .on('line', (line) => waiting.shift()(JSON.parse(line)))
const ask = async (what, value) => {
  const answer = await new Promise((r) => {
    waiting.push(r)
    child.stdin.write(`${JSON.stringify([what, value])}\n`)
  })
  if (answer.error) throw new Error(`GNOME: ${answer.error}`)
  return answer.ok
}
export const evaluate = (js) => ask('eval', js)
export const setScale = (to) => ask('scale', to)
export const picture = (file) => ask('picture', file)
export const end = () => child.stdin.end()

export async function prepare() {
  await evaluate(`const C = imports.gi.Clutter, G = imports.gi.GLib;
    const seat = (global.stage.context ? global.stage.context.get_backend() : C.get_default_backend()).get_default_seat();
    const p = seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
    const k = seat.create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE);
    const now = () => G.get_monotonic_time();
    global._cp = {
      busy: false,
      move: (x, y) => p.notify_absolute_motion(now(), x, y),
      button: (down) => p.notify_button(now(), 1, down ? 1 : 0),
      wheel: (down) => p.notify_discrete_scroll(now(), down ? 1 : 0, 1),
      key: (code, down) => k.notify_key(now(), code, down ? 1 : 0),
      path: (x0, y0, x1, y1, n) => {
        let i = 0;
        global._cp.busy = true;
        G.timeout_add(0, 8, () => {
          i++;
          global._cp.move(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n);
          global._cp.busy = i < n;
          return i < n;
        });
      },
    }; 1`)
  // The pointer starts in the hot corner, which opens the overview: every
  // click would go there and look like a fault of the app.
  for (let i = 0; i < 6; i++) await mouse.move(600 + i, 500)
  // The shell may still be starting, and Fedora shows the overview first.
  await evaluate(
    `import('resource:///org/gnome/shell/ui/main.js').then((M) => { global._main = M }); 1`,
  )
  for (let i = 0; i < 40; i++) {
    await sleep(400)
    const [starting, open] = await evaluate(
      '[Boolean(global._main?.layoutManager._startingUp ?? true), Boolean(global._main?.overview.visible)]',
    )
    if (open && !starting) await evaluate('global._main.overview.hide(); 1')
    if (!starting && !open && i > 2) break
  }
}

export const mouse = {
  move: async (x, y) => {
    await evaluate(`global._cp.move(${x}, ${y}); 1`)
    await sleep(120)
  },
  button: async (down) => {
    await evaluate(`global._cp.button(${down}); 1`)
    await sleep(70)
  },
  click: async (x, y) => {
    await mouse.move(x, y)
    await mouse.button(true)
    await mouse.button(false)
  },
  /** Moves in steps of 8 ms, as a hand does. */
  path: async (from, to, steps = 60) => {
    await evaluate(`global._cp.path(${[...from, ...to, steps].join(', ')}); 1`)
    while (await evaluate('global._cp.busy')) await sleep(40)
    await sleep(120)
  },
  drag: async (from, to, steps) => {
    await mouse.move(...from)
    await mouse.button(true)
    await mouse.path(from, to, steps)
    // A hand is never still to the pixel. XWayland takes the pointer's place
    // from the window's, and on a very busy computer that is a step old after
    // the last move (3 of 140 drops, up to 50 px off): the next pixel tells it.
    await mouse.move(to[0] + 1, to[1])
    await mouse.move(...to)
    await mouse.button(false)
    await sleep(500)
  },
  wheel: async (down) => {
    await evaluate(`global._cp.wheel(${down}); 1`)
    await sleep(140)
  },
}
/** Linux key codes: 29 = Ctrl, 50 = M. */
export const keys = async (...codes) => {
  for (const c of codes) await evaluate(`global._cp.key(${c}, true); 1`)
  for (const c of codes.reverse())
    await evaluate(`global._cp.key(${c}, false); 1`)
  await sleep(120)
}

/** Every window, from the lowest to the highest. */
export const windows = () =>
  evaluate(`global.get_window_actors().map((a) => a.meta_window).map((w) => {
    const r = w.get_frame_rect();
    return { title: w.get_title(), x: r.x, y: r.y, width: r.width, height: r.height, above: w.is_above(), everywhere: w.is_on_all_workspaces(),
      minimized: w.minimized, focus: w.has_focus(), hidden: w.is_skip_taskbar(), cls: w.get_wm_class(), x11: w.get_client_type() == 1, pid: w.get_pid() }
  })`)
export const workArea = () =>
  evaluate(
    `const a = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0); [a.x, a.y, a.width, a.height]`,
  )
