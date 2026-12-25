/**
 * The values of tokens.ts as custom properties, for the stylesheets
 * (tailwind.config.js puts them at their top). A curve is `--ease-settle`, a
 * time `--time-panel-open`; the sets keep their own names.
 */
import { curve, curves, sets, times } from './tokens.ts'

const dashed = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** Selector → `{ '--name': value }`, in the order they are written. */
export function customProperties() {
  const motion: Record<string, string> = {}
  for (const name of Object.keys(curves) as (keyof typeof curves)[])
    motion[`--ease-${dashed(name)}`] = curve(name)
  for (const [name, ms] of Object.entries(times))
    motion[`--time-${dashed(name)}`] = `${ms}ms`

  const out: Record<string, Record<string, string>> = {}
  for (const [selector, set] of Object.entries(sets))
    out[selector] = Object.fromEntries(
      Object.entries(set).map(([name, value]) => [`--${name}`, value]),
    )
  out[':root'] = { ...motion, ...out[':root'] }
  return out
}
