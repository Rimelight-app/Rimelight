// Three albums of four songs for the Windows check: WAV files made here (no
// other program needed), with title, artist, album and number in them.
// Usage: node make-music.mjs <folder>
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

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
/** A cover: two colours with a circle, 600 × 600. */
function cover([r1, g1, b1], [r2, g2, b2]) {
  const size = 600
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = y * (size * 3 + 1) + 1 + x * 3
      const k = Math.hypot(x - 380, y - 240) < 170 ? 1 : (x + y) / (4 * size)
      raw[at] = r1 + (r2 - r1) * k
      raw[at + 1] = g1 + (g2 - g1) * k
      raw[at + 2] = b1 + (b2 - b1) * k
    }
  const part = (id, data) => {
    const body = Buffer.concat([Buffer.from(id), data])
    const [head, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    head.writeUInt32BE(data.length)
    sum.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([head, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0)
  head.writeUInt32BE(size, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))])
}
const albums = [
  ['Mira Vale', 'Neon Tides', '2021', [92, 24, 140], [240, 92, 170]],
  ['The Glass Rooms', 'Cold Harbour', '2023', [10, 60, 92], [70, 170, 210]],
  ['Oskar Lind', 'Paper Lanterns', '2019', [150, 52, 20], [250, 170, 70]],
]
for (const [a, [artist, album, year, dark, light]] of albums.entries()) {
  const dir = path.join(out, artist, album)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'cover.png'), cover(dark, light))
  for (let n = 1; n <= 4; n++)
    fs.writeFileSync(path.join(dir, `0${n} Song ${a * 4 + n}.wav`), wav(42 + n * 3 + a, 220 + 40 * (a * 4 + n), { INAM: `Song ${a * 4 + n}`, IART: artist, IPRD: album, ITRK: String(n), IPRT: String(n), ICRD: year, IGNR: 'Test' }))
}
console.log(`12 songs in ${out}`)
