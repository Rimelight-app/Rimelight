import type { JSX } from 'react'
import { SettingsOptions } from '@/app/components/settings/options'
import { useAppSettings } from '@/store/app.store'
import { About } from './about'
import { Appearance } from './appearance'
import { Audio } from './audio'
import { Content } from './content'
import { Desktop } from './desktop'
import { VersionHistory } from './history'
import { Privacy } from './privacy'
import { ServersSettings } from './rimelight/servers'

const pages: Record<SettingsOptions, JSX.Element> = {
  servers: <ServersSettings />,
  appearance: <Appearance />,
  audio: <Audio />,
  content: <Content />,
  desktop: <Desktop />,
  privacy: <Privacy />,
  history: <VersionHistory />,
  about: <About />,
}

export function Pages() {
  const { currentPage } = useAppSettings()

  // An id this version doesn't know (e.g. from a newer build): the first page.
  return pages[currentPage] ?? pages.appearance
}
