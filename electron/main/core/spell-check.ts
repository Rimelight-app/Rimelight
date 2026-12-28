import { rm } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * No spell check (0.8.1). There is hardly anything to write here, and Chromium
 * asks Google for a dictionary at every start until it has one. Without a
 * language it never asks; the dictionaries it has fetched until now go.
 */
export function noSpellCheck() {
  app.on('session-created', (session) => session.setSpellCheckerLanguages([]))
  app.whenReady().then(() => {
    rm(
      join(app.getPath('userData'), 'Dictionaries'),
      { recursive: true, force: true },
      () => {},
    )
  })
}
