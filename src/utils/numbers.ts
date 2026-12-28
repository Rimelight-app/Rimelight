/** 12 345 style grouping (a narrow space that never breaks a line). */
export const fmtInt = (n: number) =>
  Math.round(n).toLocaleString('en-US').replace(/,/g, '\u202f')

/** "1.8 h", "312 h", or "26 min" for less than an hour. */
export function fmtHours(seconds: number) {
  const h = seconds / 3600
  if (h >= 100) return `${fmtInt(h)} h`
  if (h >= 1) return `${h.toFixed(1)} h`
  // Something that was heard isn't nothing.
  if (seconds > 0 && seconds < 60) return '<\u202f1 min'
  return `${Math.round(seconds / 60)} min`
}

/** A share as "37%"; never 0% for some, nor 100% for not quite all. */
export function fmtShare(part: number, all: number) {
  if (!all || part <= 0) return '0%'
  const pct = (part / all) * 100
  if (pct < 1) return '<\u202f1%'
  return `${part < all ? Math.min(99, Math.round(pct)) : 100}%`
}

export function fmtBytes(bytes: number) {
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`
}
