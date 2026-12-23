// Performance info (0.7.1): a saved trace is cleaned of server addresses,
// sign-in parameters, the home folder, the user name and the music folders,
// keeping its size and the app's own script names
// (electron/main/core/trace-scrub.ts).
// Usage: node tools/dev-rig/trace-scrub-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const { scrubTraceText } = await import(
  pathToFileURL(path.join(root, 'electron/main/core/trace-scrub.ts')).href
)

let failed = 0
const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${e.message}`)
  }
}
const asFile = (s) => Buffer.from(s, 'utf8').toString('latin1')
const secrets = [
  '/home/märta',
  'märta',
  '/mnt/Music Library',
  'keep:/opt/Rimelight/resources/app.asar',
]
const scrub = (s) => scrubTraceText(asFile(s), secrets)

t('sign-in parameters and the server address are masked', () => {
  const s =
    '"url":"https://music.example.org:4533/rest/stream.view?id=7&u=märta&t=26719a1196d2a940705a59634eb18eab&s=c19b2d&v=1.16.1&c=Rimelight"'
  const out = scrub(s)
  for (const leak of ['example', '4533', '26719a', 'c19b2d', 'm\xc3\xa4rta'])
    assert.ok(!out.includes(leak), `${leak} in ${out}`)
  assert.ok(
    out.includes('/rest/stream.view?id=7&u=') &&
      out.includes('&v=1.16.1&c=Rimelight'),
  )
  assert.equal(out.length, asFile(s).length)
})
t('p= and apiKey= are masked too', () => {
  const out = scrub(
    'http://10.0.0.5/rest/ping?p=enc:736563726574&apiKey=abcdef',
  )
  assert.ok(!/736563|abcdef|10\.0\.0\.5/.test(out), out)
})
t(
  'an address right after a letter or a digit is masked: that byte is its length',
  () => {
    for (const before of ['u', 'Z', '7', '_', '\x12']) {
      const out = scrub(`2${before}http://10.0.0.5:4533/rest/ping.view?u=dummy`)
      assert.ok(!/10\.0\.0\.5|dummy/.test(out), out)
      const file = scrub(`2${before}file:///mnt/Music/01.flac`)
      assert.ok(!/Music/.test(file), file)
    }
  },
)
t('file URLs outside the app are masked, the app’s own scripts kept', () => {
  const s =
    'file:///mnt/Music%20Library/Art%C3%ABst/01%20Song.flac file:///opt/Rimelight/resources/app.asar/out/renderer/assets/index-AB12.js'
  const out = scrub(s)
  assert.ok(!out.includes('Song'), out)
  assert.ok(
    out.includes(
      'file:///opt/Rimelight/resources/app.asar/out/renderer/assets/index-AB12.js',
    ),
  )
})
t(
  'home folder, user name and music folders are masked anywhere, any slash, ASCII case',
  () => {
    const s =
      'C:\\\\Users\\\\märta\\\\AppData /home/märta/.config /mnt/MUSIC LIBRARY/x.flac'
    const out = scrub(s)
    assert.ok(
      !/m.rta|M.RTA|Music Library/i.test(
        Buffer.from(out, 'latin1').toString('utf8'),
      ),
      out,
    )
    assert.equal(out.length, asFile(s).length)
  },
)
t('binary bytes around strings stay as they were', () => {
  const bin = Buffer.concat([
    Buffer.from([0x0a, 0x2c]),
    Buffer.from('https://host.lan/a?t=secret', 'utf8'),
    Buffer.from([0x92, 0x01, 0x05]),
  ]).toString('latin1')
  const out = scrubTraceText(bin, [])
  assert.equal(out.length, bin.length)
  assert.equal(out.slice(-3), bin.slice(-3))
  assert.equal(out.slice(0, 2), bin.slice(0, 2))
  assert.ok(!out.includes('host.lan') && !out.includes('secret'))
})
t('the function is self-contained (it runs from its source text)', () => {
  const again = new Function(`return ${scrubTraceText.toString()}`)()
  assert.equal(again('https://a.b/?u=x', []), 'https://xxx/?u=x')
})

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
