/**
 * Which songs the mini player lists as next (0.8.1): what the Next button
 * would play, one after the other. With "repeat all" the queue goes on from
 * its start, but never as far as the playing song again. Pure:
 * tools/dev-rig/mini-unit.mjs runs it.
 */
export function comingUp<T>(
  list: readonly T[],
  index: number,
  repeatAll: boolean,
  most = 3,
): { index: number; entry: T }[] {
  const out: { index: number; entry: T }[] = []
  if (!list[index]) return out
  for (let step = 1; step < list.length && out.length < most; step++) {
    const at = index + step
    if (at >= list.length && !repeatAll) break
    const i = at % list.length
    out.push({ index: i, entry: list[i] })
  }
  return out
}
