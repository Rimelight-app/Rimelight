import { BackupContent } from './backup'
import { CachesContent } from './caches'
import { FeatureContent } from './features'
import { HomeContent } from './home'
import { SidebarContent } from './sidebar'

export function Content() {
  return (
    <div className="space-y-4">
      <HomeContent />
      <SidebarContent />
      <FeatureContent />
      <CachesContent />
      <BackupContent />
    </div>
  )
}
