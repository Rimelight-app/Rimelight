// The words Rimelight says to Hyprland (0.8.1), against a stand-in for its
// socket that answers like 0.57 with Lua, 0.57 and 0.53 without, 0.52, or not
// at all. What a real Hyprland does with them: hyprland/ in this folder.
// Usage: node tools/dev-rig/hyprland-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { connectHyprland } from '../../electron/main/core/desktop/hyprland.ts'

let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'hypr-'))
let n = 0
/** A Hyprland that speaks Lua or not; `refuse`: what it says no to. */
async function stand({ lua = true, version = '0.57.0', refuse = null, silent = false, deaf = 0, slow = 0 } = {}) {
  const signature = `s${n++}`
  fs.mkdirSync(path.join(run, 'hypr', signature), { recursive: true })
  const heard = []
  const windows = [
    { address: '0xaa', pid: 7, title: 'Song - Artist', at: [0, 0], size: [900, 600], floating: false, pinned: false, workspace: { id: 3, name: '3' } },
    { address: '0xbb', pid: 7, title: 'Rimelight Mini Player', at: [9, 9], size: [340, 124], floating: true, pinned: true, workspace: { id: 3, name: '3' } },
    { address: '0xcc', pid: 8, title: 'Terminal', at: [0, 0], size: [9, 9], floating: false, pinned: false, workspace: { id: 1, name: '1' } },
  ]
  let moving = null
  const answer = (q) => {
    if (q === 'j/clients') {
      if (deaf-- > 0) return ''
      if (moving && slow-- <= 0) moving()
      return JSON.stringify(windows)
    }
    if (q === 'j/version') return JSON.stringify({ version })
    if (q === 'j/monitors')
      return JSON.stringify([
        { focused: false, x: -1, y: 0, width: 1, height: 1, scale: 1, transform: 0, reserved: [0, 0, 0, 0] },
        { focused: true, x: 0, y: 0, width: 1920, height: 1080, scale: 1.25, transform: 0, reserved: [0, 26, 0, 0] },
      ])
    if (q === 'j/getoption decoration:rounding') return JSON.stringify(refuse ? { error: 'no such option' } : { option: 'decoration:rounding', int: 5, set: true })
    if (q.startsWith('/eval') !== lua) return lua ? 'invalid' : 'eval is only supported with the lua config manager'
    if (refuse?.test(q)) return 'no'
    if (q.startsWith('[[BATCH]]')) return 'ok\n\n\nok'
    const to = /address:(0x\w+).*workspace = "([^"]+)"/.exec(q) ?? /movetoworkspacesilent ([^,]+),address:(0x\w+)/.exec(q)
    if (to) {
      const [address, name] = lua ? [to[1], to[2]] : [to[2], to[1]]
      const w = windows.find((x) => x.address === address)
      const move = () => {
        w.workspace = { id: Number(name) || -98, name: name.replace(/^name:/, '') }
        moving = null
      }
      if (slow > 0) moving = move
      else move()
    }
    return 'ok'
  }
  const server = net.createServer((c) => c.on('data', (d) => {
    heard.push(String(d))
    if (!silent) c.end(answer(String(d)))
  }))
  await new Promise((r) => server.listen(path.join(run, 'hypr', signature, '.socket.sock'), r))
  const h = connectHyprland({ HYPRLAND_INSTANCE_SIGNATURE: signature, XDG_RUNTIME_DIR: run })
  return { h, heard, windows, close: () => server.close() }
}
const main = async (h) => (await h.windows(7)).find((w) => w.title !== 'Rimelight Mini Player')

await t('another desktop: nothing to connect to', () => {
  assert.equal(connectHyprland({ XDG_RUNTIME_DIR: run }), null)
  assert.equal(connectHyprland({ HYPRLAND_INSTANCE_SIGNATURE: 'x' }), null)
})
await t('how round it cuts the corners; no answer is not a number', async () => {
  const s = await stand()
  assert.equal(await s.h.rounding(), 5)
  s.close()
  const other = await stand({ refuse: /./ })
  assert.equal(await other.h.rounding(), null)
  other.close()
})
await t('only the windows of this program', async () => {
  const s = await stand()
  assert.deepEqual((await s.h.windows(7)).map((w) => w.address), ['0xaa', '0xbb'])
  s.close()
})
await t('the free part of the current screen, in the app\'s units', async () => {
  const s = await stand()
  assert.deepEqual(await s.h.area(), { x: 0, y: 26, width: 1536, height: 838 })
  s.close()
})
await t('Lua: one rule, by title, before the window opens', async () => {
  const s = await stand()
  assert.equal(await s.h.rule('Rimelight Mini Player', { x: 672, y: 504, width: 340, height: 124 }, true), true)
  assert.equal(s.heard.at(-1), '/eval hl.window_rule({ name = "rimelight-mini", match = { title = "^Rimelight Mini Player$" }, float = true, pin = true, size = { 340, 124 }, move = { 672, 504 }, no_initial_focus = true })')
  s.close()
})
await t('the older language, as 0.53 and as 0.52 write it', async () => {
  const a = await stand({ lua: false, version: '0.53.1' })
  assert.equal(await a.h.rule('T', { x: 1, y: 2, width: 3, height: 4 }, true), true)
  assert.ok(a.heard.includes('/keyword windowrule pin on, match:title ^T$'))
  a.close()
  const b = await stand({ lua: false, version: '0.52.0' })
  assert.equal(await b.h.rule('T', { x: 1, y: 2, width: 3, height: 4 }, false), true)
  assert.ok(b.heard.includes('/keyword windowrulev2 size 3 4, title:^T$'))
  assert.ok(!b.heard.some((q) => q.includes('pin')))
  b.close()
})
for (const lua of [true, false])
  await t(`${lua ? 'Lua' : 'the older language'}: parked and back on its workspace`, async () => {
    const s = await stand({ lua })
    const w = await main(s.h)
    assert.equal(await s.h.park(w), true)
    assert.ok(s.h.isParked(await main(s.h)))
    assert.equal(await s.h.unpark(await main(s.h), w.workspace), true)
    assert.equal((await main(s.h)).workspace.name, '3')
    assert.match(s.heard.at(-2) + s.heard.at(-1), /focus/)
    s.close()
  })
await t('back to a workspace with a name, and to a special one', async () => {
  const s = await stand()
  const w = await main(s.h)
  await s.h.unpark(w, { id: -1337, name: 'web "2"' })
  assert.ok(s.heard.some((q) => q.includes('workspace = "name:web \\"2\\""')), s.heard.join('\n'))
  await s.h.unpark(w, { id: -99, name: 'special:notes' })
  assert.ok(s.heard.some((q) => q.includes('workspace = "special:notes"')))
  s.close()
})
await t('a busy one: asked again when it says nothing, and waited for while the window is on its way', async () => {
  const s = await stand({ deaf: 2, slow: 3 })
  const w = await main(s.h)
  assert.ok(w)
  assert.equal(await s.h.park(w), true)
  assert.equal((await main(s.h)).workspace.name, 'special:minimized')
  s.close()
})
await t('it says no: that isn\'t taken for parked', async () => {
  const s = await stand({ refuse: /minimized/ })
  assert.equal(await s.h.park(await main(s.h)), false)
  s.close()
})
await t('on top: asked for only when it changes; the size in whole numbers', async () => {
  const s = await stand()
  const mini = (await s.h.windows(7)).find((w) => w.pinned)
  const before = s.heard.length
  assert.equal(await s.h.pin(mini, true), true)
  assert.equal(s.heard.length, before)
  assert.equal(await s.h.pin(mini, false), true)
  assert.match(s.heard.at(-1), /pin\(\{ window = "address:0xbb", action = "off"/)
  s.close()
})
await t('size and place in one go, in whole numbers, in both languages', async () => {
  const to = { x: 9.4, y: 8.6, width: 399.6, height: 130.2 }
  for (const [lua, words] of [
    [true, /^\/eval .*resize\(\{ window = "address:0xbb", x = 400, y = 130 \}\)\) hl\.dispatch\(hl\.dsp\.window\.move\(\{ window = "address:0xbb", x = 9, y = 9, relative = false \}\)\)$/],
    [false, /^\[\[BATCH\]\]\/dispatch resizewindowpixel exact 400 130,address:0xbb;\/dispatch movewindowpixel exact 9 9,address:0xbb$/],
  ]) {
    const s = await stand({ lua })
    const mini = (await s.h.windows(7)).find((w) => w.pinned)
    assert.equal(await s.h.setBounds(mini, to), true)
    assert.match(s.heard.at(-1), words)
    assert.equal(await s.h.place(mini, { x: 100, y: 50, width: 340, height: 124 }), true)
    assert.match(s.heard.at(-1), lua ? /x = 100, y = 50, relative = false/ : /exact 100 50/)
    s.close()
  }
})
await t('an address that isn\'t one goes nowhere', async () => {
  const s = await stand()
  const w = { ...(await main(s.h)), address: '0xaa" })) os.execute("x' }
  assert.equal(await s.h.park(w), false)
  assert.equal(await s.h.unpark(w, w.workspace), false)
  assert.ok(!s.heard.some((q) => q.includes('execute')))
  s.close()
})
await t('nobody there: null and false, no error', async () => {
  const h = connectHyprland({ HYPRLAND_INSTANCE_SIGNATURE: 'gone', XDG_RUNTIME_DIR: run })
  assert.equal(await h.windows(7), null)
  assert.equal(await h.area(), null)
  assert.equal(await h.rule('T', { x: 1, y: 2, width: 3, height: 4 }, true), false)
})
fs.rmSync(run, { recursive: true, force: true })
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
