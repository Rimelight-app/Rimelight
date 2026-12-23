import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

/**
 * Test builds (0.8.0, electron-builder.test.yml) run next to the installed
 * Rimelight: another app ID and name, another data folder, no updates, and
 * they leave the old ClearPlay folder alone. electron-builder writes the name
 * of the test into the packaged package.json; a normal build has none.
 */
export const TEST_APP_ID = 'com.tonihk00.rimelight.test'
export const TEST_DATA_FOLDER = 'Rimelight Test'

function read(): string | null {
  try {
    const file = path.join(app.getAppPath(), 'package.json')
    const value = JSON.parse(fs.readFileSync(file, 'utf8')).rimelightTest
    return typeof value === 'string' && value ? value : null
  } catch {
    return null
  }
}

/** "B" in the test build of part B; null in every other build. */
export const testBuild = read()
