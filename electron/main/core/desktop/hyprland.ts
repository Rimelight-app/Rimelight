import net from 'node:net'
import path from 'node:path'

/**
 * Hyprland, a tiling desktop on Linux (0.8.1). It places every window itself
 * and ignores an app that wants to be minimized, kept on top or put somewhere.
 * It does all of that when it is asked through its own socket, the one
 * `hyprctl` uses. Only the running session changes, never the user's files.
 *
 * No Electron in here: tools/dev-rig/hyprland-unit.mjs runs it with Node.
 */

/** Where minimized windows wait; Omarchy uses the same place. */
const PARKING = 'special:minimized'

/**
 * A busy computer may take long to answer. No answer is never taken for a
 * "no" (step A: a window that had been parked was hidden as well).
 */
const ANSWER_MS = 8000
/** Asked again this often, before a window counts as lost and is hidden. */
const TRIES = 3
/** A window that moves may be listed at its old place for a moment. */
const MOVES_MS = 100
const MOVES_FOR_MS = 5000

export type HyprWindow = {
  address: string
  pid: number
  title: string
  at: [number, number]
  size: [number, number]
  floating: boolean
  pinned: boolean
  workspace: { id: number; name: string }
}

export type HyprArea = { x: number; y: number; width: number; height: number }

type HyprScreen = {
  focused: boolean
  x: number
  y: number
  width: number
  height: number
  scale: number
  transform: number
  reserved: [number, number, number, number]
}

type Env = Record<string, string | undefined>

export type Hyprland = ReturnType<typeof connectHyprland>

/** Lua and Hyprland's older language both take these without quoting. */
const isAddress = (a: string) => /^0x[0-9a-f]+$/i.test(a)
const luaText = (s: string) =>
  `"${s.replace(/[\\"]/g, '\\$&').replace(/[\r\n]/g, ' ')}"`

/** null: this isn't Hyprland. */
export function connectHyprland(env: Env) {
  const { HYPRLAND_INSTANCE_SIGNATURE: signature, XDG_RUNTIME_DIR: run } = env
  if (!signature || !run) return null
  const socket = path.join(run, 'hypr', signature, '.socket.sock')

  /** The answer's text; null when there was none. */
  const ask = (request: string) =>
    new Promise<string | null>((resolve) => {
      let answer = ''
      const c = net.connect(socket)
      const done = (text: string | null) => {
        c.destroy()
        resolve(text)
      }
      c.setTimeout(ANSWER_MS, () => done(null))
      c.on('connect', () => c.write(request))
      c.on('data', (d) => {
        answer += d
      })
      c.on('end', () => done(answer))
      c.on('error', () => done(null))
    })

  const json = async <T>(what: string): Promise<T | null> => {
    try {
      return JSON.parse((await ask(`j/${what}`)) ?? '') as T
    } catch {
      return null
    }
  }

  // Since 0.55 its settings can be Lua, and commands are then Lua, too. Asked
  // instead of taken from the version: both can still be in use. Asked again
  // until there was an answer.
  let lua: boolean | null = null
  const speaksLua = async () => {
    if (lua !== null) return lua
    const answer = await ask('/eval local x = 1')
    if (answer === null) return true
    lua = answer.trim() === 'ok'
    return lua
  }

  /** null: no answer. */
  const tell = async (luaCall: string, old: string) => {
    const answer = (await speaksLua())
      ? await ask(`/eval hl.dispatch(${luaCall})`)
      : await ask(`/dispatch ${old}`)
    return answer === null ? null : answer.trim() === 'ok'
  }
  const dispatch = async (luaCall: string, old: string) =>
    (await tell(luaCall, old)) === true

  /** The windows of this program. null: no answer. */
  const windows = async (pid: number) => {
    let all: HyprWindow[] | null = null
    for (let i = 0; i < TRIES && !all; i++) all = await json('clients')
    return all?.filter((w) => w.pid === pid) ?? null
  }

  const screens = () => json<HyprScreen[]>('monitors')
  /** In the app's units, the way it is turned. */
  const sizeOf = (s: HyprScreen) => {
    const [w, h] = [s.width / s.scale, s.height / s.scale]
    return s.transform % 2 === 1 ? [h, w] : [w, h]
  }

  /** Where the screen under a point begins; windows count from the first. */
  const origin = async ([px, py]: [number, number]) => {
    const m = (await screens())?.find((s) => {
      const [w, h] = sizeOf(s)
      return px >= s.x && px < s.x + w && py >= s.y && py < s.y + h
    })
    return m ? [m.x, m.y] : null
  }

  /**
   * Size and place together, in the desktop's own coordinates. A floating
   * window that only gets another size grows around its middle, so the place
   * always comes along, in the same breath: nothing jumps in between.
   */
  const setBounds = async (w: HyprWindow, to: HyprArea) => {
    if (!isAddress(w.address)) return false
    const [x, y] = [Math.round(to.x), Math.round(to.y)]
    const [width, height] = [Math.round(to.width), Math.round(to.height)]
    const it = `window = "address:${w.address}"`
    const answer = (await speaksLua())
      ? await ask(
          `/eval hl.dispatch(hl.dsp.window.resize({ ${it}, x = ${width}, y = ${height} })) hl.dispatch(hl.dsp.window.move({ ${it}, x = ${x}, y = ${y}, relative = false }))`,
        )
      : await ask(
          `[[BATCH]]/dispatch resizewindowpixel exact ${width} ${height},address:${w.address};/dispatch movewindowpixel exact ${x} ${y},address:${w.address}`,
        )
    const words = answer?.split(/\s+/).filter(Boolean) ?? []
    return words.length > 0 && words.every((word) => word === 'ok')
  }

  return {
    windows,
    origin,
    setBounds,

    /** The part of the current screen that is free, in the app's own units. */
    async area(): Promise<HyprArea | null> {
      const m = (await screens())?.find((s) => s.focused)
      if (!m) return null
      const [width, height] = sizeOf(m)
      const [left, top, right, bottom] = m.reserved
      return {
        x: left,
        y: top,
        width: width - left - right,
        height: height - top - bottom,
      }
    },

    /**
     * What one window of ours, known by its title, is to be. Counts only when
     * the window opens, so it comes first. The place is on the current
     * screen. The same rule again replaces the last one.
     */
    async rule(
      title: string,
      { x, y, width, height }: HyprArea,
      pinned: boolean,
    ) {
      const only = `^${title}$`
      if (await speaksLua()) {
        const answer = await ask(
          `/eval hl.window_rule({ name = "rimelight-mini", match = { title = ${luaText(only)} }, float = true, pin = ${pinned}, size = { ${width}, ${height} }, move = { ${x}, ${y} }, no_initial_focus = true })`,
        )
        return answer?.trim() === 'ok'
      }
      const version = (await json<{ version?: string }>('version'))?.version
      const [, major, minor] = /(\d+)\.(\d+)/.exec(version ?? '') ?? []
      // 0.53 changed how rules are written.
      const now = Number(major) > 0 || Number(minor) >= 53
      const parts = now
        ? [
            'float on',
            `pin ${pinned ? 'on' : 'off'}`,
            `size ${width} ${height}`,
            `move ${x} ${y}`,
            'no_initial_focus on',
          ].map((p) => `windowrule ${p}, match:title ${only}`)
        : [
            'float',
            ...(pinned ? ['pin'] : []),
            `size ${width} ${height}`,
            `move ${x} ${y}`,
            'noinitialfocus',
          ].map((p) => `windowrulev2 ${p}, title:${only}`)
      let good = true
      for (const p of parts)
        if ((await ask(`/keyword ${p}`))?.trim() !== 'ok') good = false
      return good
    },

    /** Stays on top and comes along to every workspace, or not. */
    async pin(w: HyprWindow, on: boolean) {
      if (w.pinned === on || !isAddress(w.address)) return true
      return dispatch(
        `hl.dsp.window.pin({ window = "address:${w.address}", action = "${on ? 'on' : 'off'}" })`,
        `pin address:${w.address}`,
      )
    },

    /** `to` is on the screen that has the window. */
    async place(w: HyprWindow, to: HyprArea) {
      const [left, top] = (await origin(w.at)) ?? [0, 0]
      return setBounds(w, { ...to, x: left + to.x, y: top + to.y })
    },

    /** Out of the way. false: Hyprland said that it is still where it was. */
    async park(w: HyprWindow) {
      if (!isAddress(w.address)) return false
      const asked = await tell(
        `hl.dsp.window.move({ window = "address:${w.address}", workspace = "${PARKING}", follow = false })`,
        `movetoworkspacesilent ${PARKING},address:${w.address}`,
      )
      const there = async () => {
        const now = (await windows(w.pid))?.find((o) => o.address === w.address)
        return now ? now.workspace.name === PARKING : asked === true
      }
      const until = Date.now() + MOVES_FOR_MS
      for (let looks = 1; ; looks++) {
        if (await there()) return true
        // It said no, or time is up; one slow answer isn't all of it.
        if (asked === false || (looks >= TRIES && Date.now() > until))
          return false
        await new Promise((next) => setTimeout(next, MOVES_MS))
      }
    },

    /** How round it cuts the corners of windows, in px. null: no answer. */
    async rounding() {
      const all = await json<{ int?: number }>('getoption decoration:rounding')
      return typeof all?.int === 'number' && all.int >= 0 ? all.int : null
    },

    isParked: (w: HyprWindow) => w.workspace.name === PARKING,

    /** Back to the workspace it came from, which is shown, with the keyboard. */
    async unpark(w: HyprWindow, workspace: HyprWindow['workspace']) {
      if (!isAddress(w.address)) return false
      // A number may have a name of its own; without a number the name counts.
      const { id, name } = workspace
      const to =
        id > 0 ? String(id) : name.startsWith('special') ? name : `name:${name}`
      const moved = await dispatch(
        `hl.dsp.window.move({ window = "address:${w.address}", workspace = ${luaText(to)}, follow = false })`,
        `movetoworkspacesilent ${to},address:${w.address}`,
      )
      const shown = await dispatch(
        `hl.dsp.focus({ window = "address:${w.address}" })`,
        `focuswindow address:${w.address}`,
      )
      return moved && shown
    },
  }
}
