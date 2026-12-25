// The window appears even when its first picture never comes
// (electron/main/core/show-window.ts; Wayland without a graphics chip).
// Usage: node tools/dev-rig/show-window-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { mock } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const { showWhenReady, SHOW_ANYWAY_MS } = await import(pathToFileURL(path.resolve(here, '../../electron/main/core/show-window.ts')).href)
mock.timers.enable({ apis: ['setTimeout'] })

let passed = 0
let failed = 0
const t = (name, fn) => {
  const w = new EventEmitter()
  w.webContents = new EventEmitter()
  w.shows = 0
  w.gone = false
  w.isDestroyed = () => w.gone
  w.show = () => {
    w.shows++
    w.emit('show')
  }
  showWhenReady(w)
  try {
    fn(w)
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}

t('the first picture shows the window, once', (w) => {
  w.emit('ready-to-show')
  assert.equal(w.shows, 1)
  w.webContents.emit('did-finish-load')
  mock.timers.tick(SHOW_ANYWAY_MS * 3)
  assert.equal(w.shows, 1)
})
t('no first picture: shown after the page has loaded, not before', (w) => {
  mock.timers.tick(60_000)
  assert.equal(w.shows, 0)
  w.webContents.emit('did-finish-load')
  mock.timers.tick(SHOW_ANYWAY_MS - 1)
  assert.equal(w.shows, 0)
  mock.timers.tick(1)
  assert.equal(w.shows, 1)
})
t('a window put in the tray at once stays there, also after a reload', (w) => {
  w.emit('ready-to-show')
  w.webContents.emit('did-finish-load')
  mock.timers.tick(SHOW_ANYWAY_MS)
  w.webContents.emit('did-finish-load')
  mock.timers.tick(SHOW_ANYWAY_MS)
  assert.equal(w.shows, 1)
})
t('a window closed meanwhile is left alone', (w) => {
  w.webContents.emit('did-finish-load')
  w.gone = true
  mock.timers.tick(SHOW_ANYWAY_MS)
  assert.equal(w.shows, 0)
})
console.log(`${passed} passed, ${failed} failed`)
