import type { Worker } from 'node:worker_threads'
import { answersIn } from './bytes.ts'

export type Reply = {
  id: number
  value?: unknown
  error?: string
  damaged?: boolean
}

const ENDED = 'the thread has ended'

/**
 * Questions to one of the library's threads and its answers (docs/library.md).
 * Every question gets one, also when the thread dies: a page waits for it. A
 * dead one stays dead; index.ts puts a new one in its place.
 */
export class LibraryThread {
  dead = false
  private worker: Worker
  private waiting = new Map<number, (r: Reply) => void>()
  private next = 1

  constructor(worker: Worker) {
    this.worker = worker
    worker.on('message', (r: Reply) => {
      this.waiting.get(r.id)?.(r)
      this.waiting.delete(r.id)
    })
    const gone = (error?: Error) => {
      this.dead = true
      for (const [id, done] of this.waiting)
        done({ id, error: String(error?.message ?? ENDED) })
      this.waiting.clear()
    }
    worker.on('error', gone)
    worker.on('exit', () => gone())
    worker.unref()
  }

  get idle() {
    return this.waiting.size === 0
  }

  ask(op: string, args: unknown[]): Promise<Reply> {
    if (this.dead) return Promise.resolve({ id: 0, error: ENDED })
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
