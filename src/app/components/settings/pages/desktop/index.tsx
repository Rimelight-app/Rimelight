import { DesktopSettings } from './desktop'
import { MiniPlayerSettings } from './mini-player'

export function Desktop() {
  return (
    <div className="space-y-4">
      <DesktopSettings />
      <MiniPlayerSettings />
    </div>
  )
}
