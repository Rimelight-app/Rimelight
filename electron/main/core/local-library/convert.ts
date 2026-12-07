import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { LocalTrack } from './scanner'

/**
 * ALAC from "Music on this computer" for the built-in engine, which can't
 * decode it: mpv converts the file to FLAC once (lossless, same rate and
 * bit depth), the result is kept in a cache and served from there.
 * No Electron imports: tools/dev-rig/local-alac-unit.mjs loads this file in
 * plain Node.
 */

/** The cache keeps at most this much; the least recently played go first. */
export const CACHE_CAP_BYTES = 1024 ** 3
/** A conversion that takes longer than this is stopped (never a hang). */
export const CONVERT_TIMEOUT_MS = 3 * 60_000

export type ConvertFailure = 'no-mpv' | 'failed'

export class ConvertError extends Error {
  readonly reason: ConvertFailure
  constructor(reason: ConvertFailure, message: string) {
    super(message)
    this.reason = reason
  }
}

type Track = Pick<LocalTrack, 'id' | 'path' | 'mtime' | 'codec'>

export function isAlacTrack(t: Pick<LocalTrack, 'codec'>): boolean {
  return (t.codec ?? '').toUpperCase() === 'ALAC'
}

/** The mpv arguments that write `input` as FLAC to `output`. */
export function mpvConvertArgs(input: string, output: string): string[] {
  return [
    input,
    '--no-config',
    // Embedded cover art is a video track to mpv: leave it (and subtitles) out.
    '--vid=no',
    '--sid=no',
    `--o=${output}`,
    '--of=flac',
    '--oac=flac',
  ]
}

export type ConverterOptions = {
  /** Folder of the cache, e.g. <userData>/local-cache. */
  dir: string
  /** The command that runs mpv (its path, plus any leading arguments), or null. */
  mpv: () => string[] | null
  capBytes?: number
  timeoutMs?: number
}

export function createConverter(o: ConverterOptions) {
  const cap = o.capBytes ?? CACHE_CAP_BYTES
  const timeoutMs = o.timeoutMs ?? CONVERT_TIMEOUT_MS
  const running = new Map<string, Promise<string>>()

  const fileFor = (t: Track) =>
    path.join(o.dir, `${t.id}-${Math.round(t.mtime)}.flac`)

  /**
   * The path of the track as FLAC: from the cache, or converted now. A song
   * asked for again while it converts (the player and gapless's early load)
   * shares the same run: the job is registered before anything is awaited.
   */
  function flacFor(t: Track): Promise<string> {
    const out = fileFor(t)
    const job = running.get(out)
    if (job) return job
    const started = cachedOrConvert(t, out).finally(() => running.delete(out))
    running.set(out, started)
    return started
  }

  async function cachedOrConvert(t: Track, out: string): Promise<string> {
    try {
      await fs.access(out)
      // Played again: it is the newest in the cache now.
      const now = new Date()
      await fs.utimes(out, now, now).catch(() => undefined)
      return out
    } catch {
      return convert(t, out)
    }
  }

  async function convert(t: Track, out: string): Promise<string> {
    const cmd = o.mpv()
    if (!cmd?.length) throw new ConvertError('no-mpv', 'mpv not found')
    await fs.mkdir(o.dir, { recursive: true })
    const part = `${out}.part`
    await run(cmd, mpvConvertArgs(t.path, part), timeoutMs).catch(
      async (e: Error) => {
        await fs.rm(part, { force: true }).catch(() => undefined)
        throw new ConvertError('failed', e.message)
      },
    )
    // mpv can exit 0 without writing anything (e.g. no audio track found).
    const size = await fs
      .stat(part)
      .then((s) => s.size)
      .catch(() => 0)
    if (size === 0) {
      await fs.rm(part, { force: true }).catch(() => undefined)
      throw new ConvertError('failed', 'mpv wrote no audio')
    }
    await fs.rename(part, out)
    await trim(out).catch(() => undefined)
    return out
  }

  /** Keeps the cache under the cap, deleting the least recently used first. */
  async function trim(keep: string) {
    const names = (await fs.readdir(o.dir)).filter((n) => n.endsWith('.flac'))
    const files = await Promise.all(
      names.map(async (n) => {
        const p = path.join(o.dir, n)
        const s = await fs.stat(p).catch(() => null)
        return s ? { p, size: s.size, mtime: s.mtimeMs } : null
      }),
    )
    const list = files
      .filter((f): f is NonNullable<typeof f> => !!f)
      .sort((a, b) => a.mtime - b.mtime)
    let total = list.reduce((n, f) => n + f.size, 0)
    for (const f of list) {
      if (total <= cap) break
      if (f.p === keep || running.has(f.p)) continue
      await fs.rm(f.p, { force: true }).catch(() => undefined)
      total -= f.size
    }
  }

  return { flacFor, fileFor }
}

/** Runs the command; rejects on a non-zero exit, an error or the timeout. */
function run(cmd: string[], args: string[], timeoutMs: number) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd[0], [...cmd.slice(1), ...args], {
      stdio: 'ignore',
      windowsHide: true,
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`mpv took longer than ${timeoutMs} ms`))
    }, timeoutMs)
    child.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`mpv exited with ${code ?? signal}`))
    })
  })
}
