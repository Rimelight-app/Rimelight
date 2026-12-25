import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs'
import type { SignInsLoaded, SignInTokens } from '../../preload/types'

/**
 * The file with the sign-ins, protected by the system (0.8.0): the keyring on
 * Linux, the user's account on Windows. No Electron in here, so the checks can
 * run it (tools/dev-rig/sign-ins-unit.mjs).
 *
 * Nothing is trusted that has not been read back: `save` says yes only when
 * the file on disk, opened again, holds exactly these sign-ins. The page keeps
 * its old copy until then (src/store/sign-ins.ts).
 */
export interface BoxDeps {
  file: string
  /** Asks the system; may wait for the user (a locked keyring). */
  encrypt: (text: string) => Promise<Buffer>
  decrypt: (box: Buffer) => Promise<string>
  /**
   * Without a keyring Chromium still "encrypts" on Linux, with a password
   * everybody knows, and says it worked. Such a box is no protection.
   */
  isProtected: (box: Buffer) => boolean
}

/** Chromium marks what it encrypted with that known password with "v10". */
export const protectedOnLinux = (box: Buffer) =>
  box.subarray(0, 3).toString('latin1') !== 'v10'

const valid = (value: unknown): value is SignInTokens =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.values(value).every((v) => typeof v === 'string')

export function createSignInsBox({
  file,
  encrypt,
  decrypt,
  isProtected,
}: BoxDeps) {
  /** What the file holds, once it could be opened. */
  let inFile: SignInTokens | null = null
  /** What the page asked for last: right for a reloaded page at once. */
  let latest: SignInTokens | null = null
  let last: Promise<unknown> = Promise.resolve()
  /** One after the other: two saves never write the file at the same time. */
  const queued = <T>(work: () => Promise<T>) => {
    const next = last.then(work, work)
    last = next.catch(() => {})
    return next
  }

  function readFile(): Buffer | null {
    try {
      const { v, box } = JSON.parse(readFileSync(file, 'utf8'))
      return v === 1 && typeof box === 'string'
        ? Buffer.from(box, 'base64')
        : null
    } catch {
      return null
    }
  }

  function writeFile(box: Buffer) {
    const temporary = `${file}.tmp`
    const handle = openSync(temporary, 'w', 0o600)
    try {
      writeSync(handle, JSON.stringify({ v: 1, box: box.toString('base64') }))
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(temporary, file)
  }

  async function open(box: Buffer): Promise<SignInTokens | null> {
    try {
      const value = JSON.parse(await decrypt(box))
      return valid(value) ? value : null
    } catch {
      return null
    }
  }

  /**
   * `closed`: the sign-ins are in the file, but the system didn't open it now.
   * Not when it belongs to another keyring or is damaged: those stay lost, and
   * the next sign-in replaces them.
   */
  async function load(): Promise<SignInsLoaded> {
    // A page that was loaded again: also what is still being written.
    if (latest) return { tokens: latest, stored: inFile ?? {}, closed: false }
    return queued(async () => {
      const box = readFile()
      inFile = box && (await open(box))
      const closed = Boolean(box) && !inFile && !(await systemProtects())
      const stored = inFile ?? {}
      return { tokens: stored, stored, closed }
    })
  }

  async function systemProtects() {
    try {
      return isProtected(await encrypt('{}'))
    } catch {
      return false
    }
  }

  /**
   * True: these sign-ins are in the file and were read back. An empty token
   * means "in use, but not known here": what the file has for it is kept.
   */
  function save(wanted: SignInTokens): Promise<SignInTokens | null> {
    if (!valid(wanted)) return Promise.resolve(null)
    if (Object.values(wanted).every(Boolean)) latest = wanted
    return queued(async () => {
      try {
        if (!inFile) {
          const box = readFile()
          if (box) inFile = await open(box)
        }
        // Closed for now: the file stays as it is for the next start.
        if (!inFile && existsSync(file) && !(await systemProtects()))
          return null
        const tokens: SignInTokens = {}
        for (const [who, token] of Object.entries(wanted)) {
          const known = token || inFile?.[who]
          if (known) tokens[who] = known
        }
        if (!Object.keys(tokens).length) {
          rmSync(file, { force: true })
          inFile = null
          latest = tokens
          return tokens
        }
        const text = JSON.stringify(tokens)
        const box = await encrypt(text)
        if (!isProtected(box)) return null
        writeFile(box)
        const back = readFile()
        if (!back || (await decrypt(back)) !== text) return null
        inFile = tokens
        latest = tokens
        return tokens
      } catch {
        return null
      }
    })
  }

  return { load, save, exists: () => existsSync(file) }
}
