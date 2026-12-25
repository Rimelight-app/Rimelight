import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { Worker } from 'node:worker_threads'
import { app, ipcMain } from 'electron'
import {
  IpcChannels,
  type LibraryAnswer,
  type LibraryOpened,
  type LibraryProof,
} from '../../../preload/types'
import { answersIn } from './bytes'
import createThread from './worker?nodeWorker'

/**
 * The library on this computer (docs/library.md): which file belongs to which
 * account, and the threads that work on the one in use. The window asks
 * through four channels; it never names a file.
 */

/** The writing thread goes when nothing was written for this long. */
const WRITER_IDLE_MS = 10_000

const folder = () => join(app.getPath('userData'), 'library')
const indexFile = () => join(folder(), 'accounts.json')
const fileOf = (lib: string) => join(folder(), `${lib}.db`)

/** "name@address" → the name of its file. Two addresses may share one. */
type Accounts = Record<string, string>

function accounts(): Accounts {
  try {
    const all = JSON.parse(readFileSync(indexFile(), 'utf8')) as Accounts
    return Object.fromEntries(
      Object.entries(all).filter(([, lib]) => /^[0-9a-f]{16}$/.test(lib)),
    )
  } catch {
    return {}
  }
}

function saveAccounts(all: Accounts) {
  mkdirSync(folder(), { recursive: true })
  writeFileSync(`${indexFile()}.tmp`, JSON.stringify(all))
  renameSync(`${indexFile()}.tmp`, indexFile())
}

/** Windows refuses while anybody (a virus scanner) has the file open. */
async function deleteFile(file: string) {
  for (let tries = 0; ; tries++) {
    try {
      rmSync(file, { force: true })
      return
    } catch (error) {
      if (tries === 20) throw error
      await new Promise((r) => setTimeout(r, 100))
    }
  }
}

async function deleteFiles(lib: string) {
  for (const end of ['', '-wal', '-shm', '-journal'])
    for (const kind of ['', '.read'])
      await deleteFile(`${fileOf(lib)}${kind}${end}`)
}

type Reply = { id: number; value?: unknown; error?: string; damaged?: boolean }

class Thread {
  private worker: Worker
  private waiting = new Map<number, (r: Reply) => void>()
  private next = 1
  constructor(lib: string, mode: 'read' | 'write') {
    this.worker = createThread({
      workerData: { file: fileOf(lib), mode },
      name: `library ${mode}`,
      // For what lives a moment. Up to 48 MB by itself, and kept for a while:
      // Statistics (every song once) left 60 MB behind for ten seconds.
      resourceLimits: { maxYoungGenerationSizeMb: 8 },
    })
    this.worker.on('message', (r: Reply) => {
      this.waiting.get(r.id)?.(r)
      this.waiting.delete(r.id)
    })
    const gone = (error?: Error) => {
      for (const [id, done] of this.waiting)
        done({ id, error: String(error?.message ?? 'the thread has ended') })
      this.waiting.clear()
    }
    this.worker.on('error', gone)
    this.worker.on('exit', () => gone())
    this.worker.unref()
  }
  get idle() {
    return this.waiting.size === 0
  }
  ask(op: string, args: unknown[]): Promise<Reply> {
    return new Promise((resolve) => {
      const id = this.next++
      this.waiting.set(id, resolve)
      // Handed over, not copied.
      this.worker.postMessage({ id, op, args }, answersIn(args))
    })
  }
  async close() {
    await Promise.race([
      this.ask('close', []),
      new Promise((r) => setTimeout(r, 5000)),
    ])
    await this.worker.terminate()
  }
}

let current: {
  lib: string
  reader: Thread
  writer: Thread | null
  /** A full read is under way: the writer holds its file. */
  reading?: boolean
  idle?: NodeJS.Timeout
} | null = null

/** Opening, closing and deleting one after the other. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

async function closeWriter() {
  const c = current
  if (!c?.writer) return
  clearTimeout(c.idle)
  const { writer } = c
  c.writer = null
  await writer.close()
}

async function closeCurrent() {
  const c = current
  if (!c) return
  await closeWriter()
  current = null
  await c.reader.close()
}

/** What is in the file; a damaged one is deleted and counts as empty. */
async function look(lib: string): Promise<LibraryOpened> {
  if (current?.lib !== lib) {
    await closeCurrent()
    current = { lib, reader: new Thread(lib, 'read'), writer: null }
  }
  const state = await current.reader.ask('state', [])
  if (state.damaged) {
    await throwAway(lib)
    return { lib, state: null, songs: 0, size: 0 }
  }
  if (state.error) throw new Error(state.error)
  const songs = await current.reader.ask('songCount', [])
  const size = await current.reader.ask('size', [])
  return {
    lib,
    state: (state.value ?? null) as LibraryOpened['state'],
    songs: Number(songs.value ?? 0),
    size: Number(size.value ?? 0),
  }
}

/** The file is no use: a new one takes its place. */
async function throwAway(lib: string) {
  await closeCurrent()
  await deleteFiles(lib)
  current = { lib, reader: new Thread(lib, 'read'), writer: null }
}

/**
 * The automated tests (RIMELIGHT_E2E=1 only) can do without a library, to see
 * the pages as they are before it is read. Never in normal use.
 */
const switchedOff = () =>
  process.env.RIMELIGHT_E2E === '1' && process.env.RIMELIGHT_LIBRARY === 'off'

/**
 * The library of an account. One never seen here gets a new file, unless
 * another address of the same name is there: then `others` asks for a proof
 * that it is the same server (`proof`: what that server says now).
 */
async function open(
  account: string,
  proof?: LibraryProof,
): Promise<LibraryOpened> {
  mkdirSync(folder(), { recursive: true })
  const all = accounts()
  if (all[account]) return look(all[account])
  const name = account.slice(0, account.lastIndexOf('@') + 1)
  const others = [
    ...new Set(
      Object.entries(all)
        .filter(
          ([other]) => other.slice(0, other.lastIndexOf('@') + 1) === name,
        )
        .map(([, lib]) => lib)
        .filter((lib) => existsSync(fileOf(lib))),
    ),
  ]
  if (others.length && !proof)
    return { lib: '', state: null, songs: 0, size: 0, others: true }
  for (const lib of proof ? others : []) {
    const found = await look(lib)
    if (!found.state || !(await sameServer(proof as LibraryProof))) continue
    saveAccounts({ ...accounts(), [account]: lib })
    return found
  }
  const lib = randomBytes(8).toString('hex')
  saveAccounts({ ...accounts(), [account]: lib })
  return look(lib)
}

/**
 * The same last scan to the nanosecond, or a playlist with the same id made
 * at the same time: no two servers have that in common.
 */
async function sameServer(proof: LibraryProof) {
  const state = (await current?.reader.ask('state', []))?.value as
    | LibraryOpened['state']
    | undefined
  if (proof.lastScan && state?.lastScan === proof.lastScan) return true
  const lists = (await current?.reader.ask('playlists', []))?.value
  if (typeof lists !== 'string') return false
  const mine = new Set(
    (JSON.parse(lists) as { id: string; created: string }[]).map(
      (p) => `${p.id} ${p.created}`,
    ),
  )
  return proof.playlists.some((p) => mine.has(`${p.id} ${p.created}`))
}

const text = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length < 4096

async function ask(
  kind: 'read' | 'write',
  lib: unknown,
  op: unknown,
  args: unknown,
): Promise<LibraryAnswer> {
  const c = current
  // Asked for an account that isn't in use any more: nobody waits for it.
  if (!c || c.lib !== lib || !text(op) || op === 'close') return { gone: true }
  const values = Array.isArray(args) ? args : []
  let reply: Reply
  if (kind === 'read') reply = await c.reader.ask(op, values)
  else {
    c.writer ??= new Thread(c.lib, 'write')
    clearTimeout(c.idle)
    reply = await c.writer.ask(op, values)
    const rest = () => {
      clearTimeout(c.idle)
      c.idle = setTimeout(() => {
        if (current !== c) return
        if (c.writer?.idle && !c.reading) inTurn(closeWriter)
        else rest()
      }, WRITER_IDLE_MS)
      c.idle.unref()
    }
    if (op === 'begin') c.reading = true
    if (op === 'finish' || op === 'discard') c.reading = false
    rest()
  }
  if (current !== c) return { gone: true }
  if (reply.damaged) {
    await inTurn(async () => {
      if (current === c) await throwAway(c.lib)
    })
    return { damaged: true }
  }
  if (reply.error !== undefined) return { error: reply.error }
  return { value: reply.value }
}

export function initLibraryIpc() {
  ipcMain.handle(
    IpcChannels.LibraryOpen,
    async (_, account: unknown, proof: unknown) => {
      if (account === null) return inTurn(closeCurrent).then(() => null)
      if (!text(account) || switchedOff()) return null
      return inTurn(() =>
        open(account, (proof ?? undefined) as LibraryProof | undefined),
      ).catch((error) => {
        console.warn(`[library] can't be opened: ${error}`)
        return null
      })
    },
  )
  ipcMain.handle(IpcChannels.LibraryRead, (_, lib, op, args) =>
    ask('read', lib, op, args),
  )
  ipcMain.handle(IpcChannels.LibraryWrite, (_, lib, op, args) =>
    ask('write', lib, op, args),
  )
  ipcMain.handle(IpcChannels.LibraryKeep, (_, keep: unknown) =>
    inTurn(async () => {
      if (!Array.isArray(keep) || !existsSync(folder())) return
      const all = accounts()
      const left = Object.fromEntries(
        Object.entries(all).filter(([account]) => keep.includes(account)),
      )
      if (Object.keys(left).length !== Object.keys(all).length)
        saveAccounts(left)
      const libs = new Set(Object.values(left))
      if (current && !libs.has(current.lib)) await closeCurrent()
      // Also what a crash or an older version left behind.
      for (const name of readdirSync(folder())) {
        const lib = /^([0-9a-f]{16})\.db/.exec(name)?.[1]
        if (lib && !libs.has(lib) && lib !== current?.lib)
          await deleteFile(join(folder(), name))
      }
    }),
  )
  // The writer tidies its file before the app goes.
  let asked = false
  app.on('before-quit', () => {
    if (asked) return
    asked = true
    inTurn(closeCurrent)
  })
}
