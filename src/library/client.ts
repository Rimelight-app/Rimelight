import type { LibraryDb } from '../../electron/main/core/library/db'
import type { LibraryAnswer } from '../../electron/preload/types'
import { useLibraryStore } from './store'

/** Another account is in use by now, or none. */
export class LibraryGone extends Error {}
/** The file was damaged and is deleted. */
export class LibraryDamaged extends Error {}

type Methods = {
  [K in keyof LibraryDb as LibraryDb[K] extends (...a: never[]) => unknown
    ? K
    : never]: LibraryDb[K]
}
type Args<K extends keyof Methods> = Parameters<Methods[K]>
type Value<K extends keyof Methods> = ReturnType<Methods[K]>

const unwrap = (answer: LibraryAnswer) => {
  if ('value' in answer) return answer.value
  if ('gone' in answer) throw new LibraryGone()
  if ('damaged' in answer) throw new LibraryDamaged()
  throw new Error(answer.error)
}

const lib = () => {
  const { lib: name } = useLibraryStore.getState()
  if (!name) throw new LibraryGone()
  return name
}

/** One question to the library on its reading thread. */
export const read = async <K extends keyof Methods>(op: K, ...args: Args<K>) =>
  unwrap(await window.api.library.read(lib(), op, args)) as Value<K> | null

/** One change, on its writing thread. */
export const write = async <K extends keyof Methods>(op: K, ...args: Args<K>) =>
  unwrap(await window.api.library.write(lib(), op, args)) as Value<K>
