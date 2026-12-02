/**
 * mpv's `loadfile` command changed in mpv 0.38 (DOCS/interface-changes.rst):
 * an `index` argument was added before `options`.
 *   mpv < 0.38:  loadfile <url> [<flags> [<options>]]
 *   mpv >= 0.38: loadfile <url> [<flags> [<index> [<options>]]]
 * Windows bundles 0.41; Linux uses the system mpv (Fedora: recent; Debian 12
 * and Ubuntu 24.04: 0.35 / 0.37). Pure functions: tools/dev-rig/gapless-unit.mjs
 * checks them under plain Node.
 */

/** true: mpv >= 0.38 (index argument); null: version not recognised. */
export function loadfileTakesIndex(version: string | null | undefined) {
  const m = /^(?:mpv\s+)?v?(\d+)\.(\d+)/.exec(String(version ?? '').trim())
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  return major > 0 || minor >= 38
}

/**
 * The command array for `loadfile` with per-file options (applied while the
 * file plays, restored afterwards). Option values are numbers here, never
 * text from outside (a comma would start another option).
 */
export function loadfileCommand(
  url: string,
  flags: 'replace' | 'append',
  options: Record<string, number>,
  takesIndex: boolean,
): unknown[] {
  const opts = Object.entries(options)
    .map(([k, v]) => `${k}=${Math.trunc(v)}`)
    .join(',')
  return takesIndex
    ? ['loadfile', url, flags, -1, opts]
    : ['loadfile', url, flags, opts]
}
