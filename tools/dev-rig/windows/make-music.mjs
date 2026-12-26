// Three albums of four songs for the Windows check: WAV files made here (no
// other program needed), with title, artist, album and number in them.
// Usage: node make-music.mjs <folder>
import fs from 'node:fs'
import path from 'node:path'

const RATE = 22050
const out = process.argv[2]
const chunk = (id, data) => {
  const head = Buffer.alloc(8)
  head.write(id, 0, 'latin1')
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
}
const info = (tags) =>
  chunk('LIST', Buffer.concat([Buffer.from('INFO'), ...Object.entries(tags).map(([k, v]) => chunk(k, Buffer.from(`${v}\0`, 'utf8')))]))
function wav(seconds, hz, tags) {
  const data = Buffer.alloc(RATE * seconds * 2)
  for (let i = 0; i < RATE * seconds; i++) data.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * hz * i) / RATE)), i * 2)
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0)
  fmt.writeUInt16LE(1, 2)
  fmt.writeUInt32LE(RATE, 4)
  fmt.writeUInt32LE(RATE * 2, 8)
  fmt.writeUInt16LE(2, 12)
  fmt.writeUInt16LE(16, 14)
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), info(tags), chunk('data', data)])
  return chunk('RIFF', body)
}
const albums = [
  ['Mira Vale', 'Neon Tides', '2021'],
  ['The Glass Rooms', 'Cold Harbour', '2023'],
  ['Oskar Lind', 'Paper Lanterns', '2019'],
]
for (const [a, [artist, album, year]] of albums.entries()) {
  const dir = path.join(out, artist, album)
  fs.mkdirSync(dir, { recursive: true })
  for (let n = 1; n <= 4; n++)
    fs.writeFileSync(path.join(dir, `0${n} Song ${a * 4 + n}.wav`), wav(42 + n * 3 + a, 220 + 40 * (a * 4 + n), { INAM: `Song ${a * 4 + n}`, IART: artist, IPRD: album, ITRK: String(n), IPRT: String(n), ICRD: year, IGNR: 'Test' }))
}
console.log(`12 songs in ${out}`)
