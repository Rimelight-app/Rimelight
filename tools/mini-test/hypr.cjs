// Talks to Hyprland through its own socket (what hyprctl does), so nothing
// has to be installed or started for it. Only the running session changes.
const net = require('node:net')
const path = require('node:path')

const signature = process.env.HYPRLAND_INSTANCE_SIGNATURE
const active = process.platform === 'linux' && !!signature && !!process.env.WAYLAND_DISPLAY
const log = []

function ask(request) {
  const socket = path.join(process.env.XDG_RUNTIME_DIR || '/tmp', 'hypr', signature, '.socket.sock')
  return new Promise((resolve) => {
    let answer = ''
    const c = net.connect(socket)
    const done = (text) => {
      c.destroy()
      const short = request.startsWith('j/') ? `${text.length} characters` : text.trim().slice(0, 300)
      log.push(`${request.slice(0, 400)}  ->  ${short}`)
      resolve(text)
    }
    c.setTimeout(2000, () => done(answer || 'no answer in 2 s'))
    c.on('connect', () => c.write(request))
    c.on('data', (d) => { answer += d })
    c.on('end', () => done(answer))
    c.on('error', (e) => done(`error: ${e.message}`))
  })
}

const json = async (what) => {
  try { return JSON.parse(await ask(`j/${what}`)) } catch { return null }
}

// 0.55 and newer speak Lua when the config does. Asked, not guessed by version.
let lua = null
async function speaksLua() {
  if (lua === null) lua = (await ask('/eval local x = 1')).trim() === 'ok'
  return lua
}
const quote = (s) => `"${String(s).replace(/[\\"]/g, '\\$&')}"`

/** The rule for one window title; has to be there before the window opens. */
async function rule(title, { w, h, x, y, pin }) {
  const re = `^${title}$`
  if (await speaksLua()) {
    return ask(`/eval hl.window_rule({ name = "rimelight-mini", match = { title = ${quote(re)} }, ` +
      `float = true, pin = ${!!pin}, size = { ${w}, ${h} }, move = { ${x}, ${y} }, no_initial_focus = true })`)
  }
  const answers = []
  const v = (await json('version'))?.version || ''
  const [, major, minor] = /(\d+)\.(\d+)/.exec(v) || []
  const block = +major > 0 || +minor >= 53
  const rules = block
    ? ['float on', ...(pin ? ['pin on'] : []), `size ${w} ${h}`, `move ${x} ${y}`, 'no_initial_focus on'].map((r) => `windowrule ${r}, match:title ${re}`)
    : ['float', ...(pin ? ['pin'] : []), `size ${w} ${h}`, `move ${x} ${y}`, 'noinitialfocus'].map((r) => `windowrulev2 ${r}, title:${re}`)
  for (const r of rules) answers.push((await ask(`/keyword ${r}`)).trim())
  return answers.join(' | ')
}

const windowOf = async (title) =>
  (await json('clients'))?.find((c) => c.pid === process.pid && c.title === title) ?? null

async function dispatch(luaCode, old) {
  return (await speaksLua()) ? ask(`/eval hl.dispatch(${luaCode})`) : ask(`/dispatch ${old}`)
}
const pin = (address, on) =>
  dispatch(`hl.dsp.window.pin({ window = "address:${address}", action = "${on ? 'on' : 'off'}" })`, `pin address:${address}`)

/** Minimize: parked the way Omarchy parks windows. */
const park = (address) =>
  dispatch(`hl.dsp.window.move({ window = "address:${address}", workspace = "special:minimized", follow = false })`,
    `movetoworkspacesilent special:minimized,address:${address}`)
async function unpark(address, workspace) {
  const a = await dispatch(`hl.dsp.window.move({ window = "address:${address}", workspace = ${quote(workspace)}, follow = false })`,
    `movetoworkspacesilent ${workspace},address:${address}`)
  const b = await dispatch(`hl.dsp.focus({ window = "address:${address}" })`, `focuswindow address:${address}`)
  return `${a.trim()} | ${b.trim()}`
}
/** The free area of the screen that has the focus, in the window's own units. */
async function area() {
  const m = (await json('monitors'))?.find((x) => x.focused)
  if (!m) return null
  const turned = m.transform % 2 === 1
  const w = (turned ? m.height : m.width) / m.scale
  const h = (turned ? m.width : m.height) / m.scale
  const [l, t, r, b] = m.reserved
  return { x: l, y: t, width: w - l - r, height: h - t - b, scale: m.scale, hz: m.refreshRate }
}
module.exports = { active, log, json, rule, windowOf, pin, park, unpark, area, speaksLua }
