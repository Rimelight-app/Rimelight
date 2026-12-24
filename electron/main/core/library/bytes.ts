/**
 * The server's answers on their way to the library's thread (docs/library.md):
 * window → bridge → main process → thread. Each of them gets a copy, and a
 * first read of 10 000 songs left more than 100 MB of copies behind, until the
 * next time somebody tidied up. So each gives its own back as soon as the next
 * one has it. No Electron and no window in here.
 */

/** The answers among the arguments of a write: alone, or in a list by name. */
export function answersIn(args: unknown[]): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>()
  const look = (value: unknown, deeper: number) => {
    if (value instanceof Uint8Array) {
      // Not a piece of something larger that others may use.
      if (value.byteLength === value.buffer.byteLength)
        found.add(value.buffer as ArrayBuffer)
    } else if (deeper && value && typeof value === 'object')
      for (const inner of Object.values(value)) look(inner, deeper - 1)
  }
  for (const arg of args) look(arg, 2)
  return [...found]
}

/** Nobody needs these any more. */
export function giveBack(args: unknown[]) {
  // Not in TypeScript's ES2023; in Chromium and Node.js since 2023.
  for (const answer of answersIn(args))
    (answer as ArrayBuffer & { transfer(size: number): void }).transfer(0)
}
