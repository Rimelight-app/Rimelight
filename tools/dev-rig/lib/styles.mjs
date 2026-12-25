// The stylesheets as the checks need them (0.8.0): every name of
// src/design/tokens.ts replaced by its value, so a check still reads
// "rgb(0 0 0 / 0.35)" and not "var(--menu-fill)".
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
// Windows checks files out with CRLF line endings.
export const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n')
export const load = (p) => import(pathToFileURL(path.join(root, p)).href)

const { customProperties } = await load('src/design/css.ts')
/** Selector → its custom properties. */
export const sets = customProperties()
/** One set as text, a declaration per line. */
export const setText = (selector) =>
  Object.entries(sets[selector]).map(([name, value]) => `${name}: ${value};`).join('\n')

// Names that have another value in another set stay as they are.
const values = new Map()
for (const set of Object.values(sets))
  for (const [name, value] of Object.entries(set))
    values.set(name, values.has(name) && values.get(name) !== value ? null : value)
export const withValues = (css) =>
  css.replace(/var\((--[\w-]+)\)/g, (all, name) => values.get(name) ?? all)
export const styles = (p) => withValues(read(p))
