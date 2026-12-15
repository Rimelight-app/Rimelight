import { InterfaceSettings } from '../rimelight/interface'
import { EffectsSettings } from './effects'
import { FullscreenSettings } from './fullscreen'
import { ThemeSettings } from './theme'

export function Appearance() {
  return (
    <div className="space-y-4">
      <ThemeSettings />
      <InterfaceSettings />
      <FullscreenSettings />
      <EffectsSettings />
    </div>
  )
}
