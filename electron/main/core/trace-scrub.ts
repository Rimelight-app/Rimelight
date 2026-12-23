/**
 * Cleans a saved performance trace (0.7.1) before anyone sees it: Chromium's
 * timeline records request URLs, script URLs and file paths, which can carry
 * the server's address, Subsonic sign-in parameters (u, t, s, p, apiKey…),
 * the user's name (in their home folder) and where their music is.
 *
 * Every match is overwritten with "x" of the same length, so the file keeps
 * its exact size and structure (Perfetto's binary format stores strings with
 * their lengths) and still opens in ui.perfetto.dev. The text is the file read
 * as latin1: one character per byte, so lengths in characters are lengths in
 * bytes, and UTF-8 names are matched byte for byte.
 *
 * `scrubTraceText` must stay self-contained (no imports, no outside names):
 * it is also sent as source text to a worker thread, so the main process
 * never stops for a large file.
 */
export function scrubTraceText(text: string, secrets: string[]): string {
  const mask = (s: string) => 'x'.repeat(s.length)
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Characters that end a URL or a parameter value in a trace string (and
  // bytes 0x80+ except as whole UTF-8 characters: in the binary format the
  // byte after a string can be any byte).
  const stop = '\\s"\'<>`\\\\\\x00-\\x1f\\x7f-\\xff'
  const utf8 =
    '[\\xc2-\\xdf][\\x80-\\xbf]|[\\xe0-\\xef][\\x80-\\xbf]{2}|[\\xf0-\\xf4][\\x80-\\xbf]{3}'
  let out = text
  // 1. Sign-in parameters, wherever a query string is.
  out = out.replace(
    new RegExp(
      `([?&](?:u|t|s|p|apiKey|apikey|token|jwt|password|username)=)[^&#${stop}]*`,
      'g',
    ),
    (m: string, key: string) => key + mask(m.slice(key.length)),
  )
  // 2. The address part of every web URL (user, host, port). No word boundary
  //    in front (0.8.0): in the binary format the byte before a string is its
  //    length, and 117 characters look like the letter "u".
  out = out.replace(
    new RegExp(`((?:https?|wss?|ftp)://)((?:[^/?#${stop}]|${utf8})+)`, 'gi'),
    (_, scheme: string, host: string) => scheme + mask(host),
  )
  // 3. The path of every file URL, except the app's own files (passed as
  //    secrets prefixed with "keep:").
  const keep = secrets
    .filter((s) => s.startsWith('keep:'))
    .map((s) => s.slice(5))
    .filter(Boolean)
  out = out.replace(
    new RegExp(`file://((?:[^?#${stop}]|${utf8})*)`, 'gi'),
    (all: string, p: string) =>
      keep.some((k) => p.startsWith(k)) ? all : `file://${mask(p)}`,
  )
  // 4. Anything else known to be private, written out anywhere: the home
  //    folder (also with the other slash and URL-encoded), the user name, the
  //    music folders.
  const plain = new Set<string>()
  for (const s of secrets) {
    if (!s || s.startsWith('keep:') || s.length < 3) continue
    // As UTF-8 bytes read back as latin1 (what the file holds).
    const b = Buffer.from(s, 'utf8').toString('latin1')
    plain.add(b)
    plain.add(b.replace(/\\/g, '/'))
    plain.add(b.replace(/\//g, '\\'))
    plain.add(b.replace(/\\/g, '\\\\'))
    plain.add(encodeURI(s.replace(/\\/g, '/')))
  }
  const list = [...plain].sort((a, b) => b.length - a.length)
  if (list.length)
    out = out.replace(new RegExp(list.map(esc).join('|'), 'gi'), mask)
  return out
}
