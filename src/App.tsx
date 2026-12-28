import { useRef } from 'react'
import { isDesktop } from 'react-device-detect'
import { RouterProvider } from 'react-router-dom'
import { Linux } from '@/app/components/controls/linux'
import { EffectsObserver } from '@/app/observers/effects-observer'
import { HandoffObserver } from '@/app/observers/handoff-observer'
import { KeepAwakeObserver } from '@/app/observers/keep-awake-observer'
import { LocalLibraryObserver } from '@/app/observers/local-library-observer'
import { MediaSessionObserver } from '@/app/observers/media-session-observer'
import { QueueObserver } from '@/app/observers/queue-observer'
import { ScrobbleObserver } from '@/app/observers/scrobble-observer'
import { ServerObserver } from '@/app/observers/server-observer'
import { ServerTypeNotice } from '@/app/observers/server-type-notice'
import { SleepObserver } from '@/app/observers/sleep-observer'
import { TaskbarProgressObserver } from '@/app/observers/taskbar-progress-observer'
import { ThemeObserver } from '@/app/observers/theme-observer'
import { ToastContainer } from '@/app/observers/toast-container'
import { UpdateObserver } from '@/app/observers/update-observer'
import { Mobile } from '@/app/pages/mobile'
import { page } from '@/routes/page'
import { router } from '@/routes/router'
import { useAppSettings } from '@/store/app.store'
import { isDesktop as isElectron, isLinux } from '@/utils/desktop'

const SettingsDialog = page(() => import('@/app/components/settings/dialog'))

/** With all its pages a sixth of the app's code: loaded when it is opened for
 * the first time, not at every start (0.8.1). */
function Settings() {
  const { openDialog } = useAppSettings()
  const asked = useRef(false)
  asked.current ||= openDialog
  return asked.current ? <SettingsDialog /> : null
}

function App() {
  if (!isDesktop && window.innerHeight > window.innerWidth) return <Mobile /> // Support tablets but not phones

  return (
    <>
      {isElectron() && <UpdateObserver />}
      {isElectron() && <LocalLibraryObserver />}
      {isElectron() && <TaskbarProgressObserver />}
      {isElectron() && <KeepAwakeObserver />}
      <MediaSessionObserver />
      <ThemeObserver />
      <EffectsObserver />
      <ScrobbleObserver />
      <ServerObserver />
      <ServerTypeNotice />
      <SleepObserver />
      <QueueObserver />
      <HandoffObserver />
      <Settings />
      {/* A click shows at once, as in 0.7.5: by itself React Router 7 keeps the
          old page, with its menu, until the new one is ready. */}
      <div className="isolate">
        <RouterProvider router={router} useTransitions={false} />
      </div>
      <div aria-hidden className="cp-page-off" />
      <ToastContainer />
      {isLinux && <Linux />}
    </>
  )
}

export default App
