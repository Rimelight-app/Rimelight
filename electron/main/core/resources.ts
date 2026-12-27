import { is } from '@electron-toolkit/utils'
import { app } from 'electron'
import { join } from 'path'

/** Icons and pictures that lie next to the program. */
export const resourcesPath = join(
  is.dev ? app.getAppPath() : process.resourcesPath,
  'resources',
)
