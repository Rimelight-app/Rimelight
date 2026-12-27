import { useEffect, useState } from 'react'
import { useNavigate, useNavigationType } from 'react-router-dom'
import { usePlayerStore } from '@/store/player.store'
import { MouseButton } from '@/utils/browser'


const useNavigationHistory = () => {
  const navigationType = useNavigationType()
  const navigate = useNavigate()

  const [canGoBack, setCanGoBack] = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: using navigationType to trigger
  useEffect(() => {
    setCanGoBack(false)
    setCanGoForward(false)

    const handleHistoryChange = () => {
      setCanGoBack(window.history.state?.idx > 0)
      setCanGoForward(window.history.state?.idx < window.history.length - 1)
    }

    handleHistoryChange()

    window.addEventListener('popstate', handleHistoryChange)

    return () => {
      window.removeEventListener('popstate', handleHistoryChange)
    }
  }, [navigationType])

  const goBack = () => {
    if (canGoBack) navigate(-1)
  }

  const goForward = () => {
    if (canGoForward) navigate(1)
  }

  // Mouse back/forward buttons (3/4) on every system. Electron does not
  // navigate on them by itself. Back first closes the fullscreen player if
  // it is open. Reads window.history.state directly to avoid stale closures.
  useEffect(() => {
    const handleMouseButtons = (e: MouseEvent) => {
      if (e.button !== MouseButton.Back && e.button !== MouseButton.Forward) {
        return
      }
      e.preventDefault()
      if (e.button === MouseButton.Back) {
        const { fullscreen } = usePlayerStore.getState()
        if (fullscreen.isFullscreen) {
          fullscreen.setIsFullscreen(false)
        } else if (window.history.state?.idx > 0) {
          navigate(-1)
        }
      } else if (window.history.state?.idx < window.history.length - 1) {
        navigate(1)
      }
    }
    // Some systems also start a native back/forward on mousedown.
    const swallow = (e: MouseEvent) => {
      if (e.button === MouseButton.Back || e.button === MouseButton.Forward) {
        e.preventDefault()
      }
    }

    window.addEventListener('mouseup', handleMouseButtons)
    window.addEventListener('mousedown', swallow)
    return () => {
      window.removeEventListener('mouseup', handleMouseButtons)
      window.removeEventListener('mousedown', swallow)
    }
  }, [navigate])

  return { canGoBack, canGoForward, goBack, goForward }
}

export default useNavigationHistory
