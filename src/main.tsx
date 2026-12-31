import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import 'react-toastify/dist/ReactToastify.css'

import '@fontsource-variable/inter'
import '@/themes.css'
import '@/index.css'
import '@/liquid.css'
import '@/theme-tiles.css'

import '@/i18n'

import App from '@/App'

import { queryClient } from '@/lib/queryClient'
import { startLibrary, watchSongChanges } from '@/library'
import { songsChangedElsewhere } from '@/playback/commands'
import { initMpvEngine } from '@/playback/mpv-player'
import { startPlayer, startSound } from '@/playback/start'
import { startMovingLyrics } from '@/service/lyrics-move'
import { startMiniPlayer } from '@/service/mini-player'
import { forgetLikes } from '@/store/likes.store'
import { forgetRatings } from '@/store/ratings.store'
import { startSignIns } from '@/store/sign-ins'
import { blockFeatures } from '@/utils/browser'
import { installFrameOverlay } from '@/utils/frame-overlay'
import { installTestHook } from '@/utils/test-hook'

blockFeatures()
installTestHook()
installFrameOverlay()
startSignIns()
startPlayer()
startMiniPlayer()
watchSongChanges((songs) => {
  songsChangedElsewhere(songs)
  forgetRatings(songs.map((s) => s.id))
  forgetLikes(songs.map((s) => s.id))
})
startLibrary()
startMovingLyrics()

// The audio engine (built-in or mpv) must be known before the player renders.
const engineReady = Promise.race([
  initMpvEngine(),
  new Promise((resolve) => setTimeout(resolve, 3000)),
])

engineReady.finally(() => {
  startSound()
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  )
})
