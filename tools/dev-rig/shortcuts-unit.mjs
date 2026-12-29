// The shortcuts (0.8.2): one list in src/shortcuts/index.ts for the code and
// for the "Keyboard Shortcuts" window.
//   - whoever listens to a key takes it from the list
//   - every shortcut of the list is listened to, and none is used twice
//   - every one has a text, and shows as it stands on the keys
//   - the mini player, a window of its own, has the same keys
// Usage: node tools/dev-rig/shortcuts-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { isKey, keyChoices, shortcutGroups, shortcuts } = await import(pathToFileURL(path.join(root, 'src/shortcuts/index.ts')).href)
const en = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/en.json'), 'utf8'))
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 12).join('\n      ')}`)
  }
}
const files = fs
  .readdirSync(path.join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
  .map((f) => path.relative(root, path.join(f.parentPath, f.name)))
const text = new Map(files.map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]))
const app = [...text].filter(([f]) => !/^src\/(shortcuts|mini)\//.test(f.replaceAll('\\', '/')))

t('nobody listens to a key that isn\'t in the list', () => {
  const wrong = []
  for (const [f, s] of app)
    for (const m of s.matchAll(/\b(use(?:Audio)?Hotkeys|useToggleKey)\(\s*([^,\s)]+)/g)) {
      // Their own definitions, where the keys are a parameter.
      if (f.endsWith('use-audio-hotkeys.tsx') && m[2].startsWith('keys')) continue
      if (!/^shortcuts\.\w+\.keys$/.test(m[2])) wrong.push(`${f}: ${m[0]}`)
    }
  assert.deepEqual(wrong, [])
})
t('no key with Ctrl is read by hand', () => {
  // Text fields, menus and rows have keys of their own; those with Ctrl are
  // the app's. Allowed: what is only kept from Chromium.
  const allowed = [/src\/utils\/browser\.ts$/, /src\/app\/components\/ui\/sidebar\.tsx$/]
  const wrong = app.filter(([f, s]) => !allowed.some((a) => a.test(f.replaceAll('\\', '/'))) && /(ctrlKey|metaKey)\s*&&[^\n]*\.(key|code)\s*===/.test(s)).map(([f]) => f)
  assert.deepEqual(wrong, [])
  assert.ok(!/SHORTCUT/.test(text.get(path.normalize('src/app/components/ui/sidebar.tsx'))))
})
t('every shortcut of the list does something', () => {
  const all = app.map(([, s]) => s).join('\n')
  const dead = Object.keys(shortcuts).filter((k) => k !== 'queueMove' && !all.includes(`shortcuts.${k}`))
  assert.deepEqual(dead, [])
  // The arrows of the queue stand among PageUp, Home and the rest.
  assert.match(all, /ArrowUp: index - 1,\s*ArrowDown: index \+ 1/)
})
t('no key is used twice', () => {
  const keys = Object.values(shortcuts).flatMap((s) => [s.keys].flat().map((k) => k.split('+').map((x) => (x === 'mod' ? 'ctrl' : x)).sort().join('+')))
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [])
})
t('the window lists every one of them, with a text', () => {
  const listed = shortcutGroups.flatMap((g) => g.shortcuts)
  assert.equal(listed.length, Object.keys(shortcuts).length)
  const missing = [...listed.map((s) => s.label), ...shortcutGroups.map((g) => g.label)].filter((label) => typeof label.split('.').reduce((o, k) => o?.[k], en) !== 'string')
  assert.deepEqual(missing, [])
})
t('they show as they stand on the keys', () => {
  const shown = (s) => keyChoices(s).map((k) => k.join('+')).join(' or ')
  assert.equal(shown(shortcuts.search), 'Ctrl+K or Ctrl+F or /')
  assert.equal(shown(shortcuts.mute), 'Ctrl+Shift+M')
  assert.equal(shown(shortcuts.logout), 'Shift+Ctrl+Q')
  assert.equal(shown(shortcuts.settings), 'Ctrl+,')
  assert.equal(shown(shortcuts.list), 'Ctrl+/')
  assert.equal(shown(shortcuts.previous), 'Ctrl+←')
  assert.equal(shown(shortcuts.play), 'Space')
  assert.equal(shown(shortcuts.selectNone), 'Esc')
  assert.equal(shown(shortcuts.queueMove), '↑ or ↓')
})
t('a row\'s own keys', () => {
  assert.ok(isKey({ key: 'Enter' }, shortcuts.queuePlay))
  assert.ok(isKey({ key: 'Delete' }, shortcuts.queueRemove))
  assert.ok(!isKey({ key: 'Backspace' }, shortcuts.queueRemove))
})
t('the mini player has the same keys', () => {
  const mini = text.get(path.normalize('src/mini/mini.tsx'))
  for (const [code, name] of [['KeyM', 'mini'], ['ArrowLeft', 'previous'], ['ArrowRight', 'next'], ['ArrowUp', 'raiseVolume'], ['ArrowDown', 'lowerVolume'], ['KeyS', 'shuffle'], ['KeyR', 'repeat']]) {
    assert.match(mini, new RegExp(`${code}: \\(\\) =>`), code)
    assert.equal(shortcuts[name].keys, `mod+${code.replace(/Key|Arrow/, '').toLowerCase()}`)
  }
})
