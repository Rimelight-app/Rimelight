import type { Edit } from '../../electron/main/core/library/db'

/**
 * Likes and ratings made here a moment ago (the server has them). An answer
 * that was asked for before such a change doesn't know it yet, so it goes on
 * top of that answer (docs/library.md).
 */
const made = new Map<string, Edit & { at: number }>()

export function remember(edit: Edit) {
  const before = made.get(edit.id)
  made.set(edit.id, { ...before, ...edit, at: Date.now() })
}

/** Everything changed since then. Older ones are no longer needed. */
export function editsSince(time: number): Edit[] {
  return [...made.values()]
    .filter((e) => e.at >= time)
    .map(({ at: _, ...edit }) => edit)
}

export const forgetEdits = () => made.clear()
