/**
 * MD5 of a text (UTF-8), as Subsonic's sign-in asks for: the token is
 * md5(password + salt). Not for anything that has to be safe by itself.
 * RFC 1321; checked against Node's own (tools/dev-rig/security-unit.mjs).
 */
const SHIFTS = [
  [7, 12, 17, 22],
  [5, 9, 14, 20],
  [4, 11, 16, 23],
  [6, 10, 15, 21],
]
const SINES = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32),
)

export function md5(text: string): string {
  const bytes = new TextEncoder().encode(text)
  // The text, a one bit, zeros, and its length in bits: whole 64-byte blocks.
  const size = (((bytes.length + 8) >> 6) + 1) * 64
  const data = new DataView(new ArrayBuffer(size))
  bytes.forEach((b, i) => {
    data.setUint8(i, b)
  })
  data.setUint8(bytes.length, 0x80)
  data.setUint32(size - 8, bytes.length * 8, true)
  data.setUint32(size - 4, Math.floor(bytes.length / 2 ** 29), true)

  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let block = 0; block < size; block += 64) {
    let [a, b, c, d] = [a0, b0, c0, d0]
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      let f: number
      let word: number
      if (round === 0) {
        f = (b & c) | (~b & d)
        word = i
      } else if (round === 1) {
        f = (d & b) | (~d & c)
        word = (5 * i + 1) % 16
      } else if (round === 2) {
        f = b ^ c ^ d
        word = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        word = (7 * i) % 16
      }
      const sum =
        (a + f + SINES[i] + data.getUint32(block + word * 4, true)) | 0
      const shift = SHIFTS[round][i % 4]
      a = d
      d = c
      c = b
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0
    }
    a0 = (a0 + a) | 0
    b0 = (b0 + b) | 0
    c0 = (c0 + c) | 0
    d0 = (d0 + d) | 0
  }
  const out = new DataView(new ArrayBuffer(16))
  ;[a0, b0, c0, d0].forEach((v, i) => {
    out.setInt32(i * 4, v, true)
  })
  return Array.from(new Uint8Array(out.buffer), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
