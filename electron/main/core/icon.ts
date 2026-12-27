import { platform } from '@electron-toolkit/utils'
import { nativeImage } from 'electron'
import { join } from 'path'
import { resourcesPath } from './resources'

export function appIcon() {
  let icon = 'icon.png'

  if (platform.isWindows) icon = 'icon.ico'

  const iconImage = join(resourcesPath, 'icons', icon)

  return nativeImage.createFromPath(iconImage)
}
