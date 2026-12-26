import { type ToastOptions, toast } from 'react-toastify'
import i18n from '@/i18n'
import { logger } from '@/utils/logger'

const TOAST = 'download'

/** One message for all: it says "started" until the last one has ended. */
function tell(
  what: 'started' | 'completed' | 'failed',
  options: Pick<ToastOptions, 'type' | 'autoClose' | 'isLoading'>,
) {
  const text = i18n.t(`downloads.${what}`)
  if (toast.isActive(TOAST)) toast.update(TOAST, { ...options, render: text })
  else toast(text, { ...options, toastId: TOAST })
}

/**
 * On their way. Kept here and not in a component: the menu a download is
 * started from is closed long before it ends.
 */
const running = new Set<string>()
let someFailed = false
let listening = false

function listen() {
  if (listening) return
  listening = true
  window.api.onDownloadEnded((id, ok) => {
    running.delete(id)
    if (!ok) {
      logger.error('[DownloadDesktop] - Failed to download fileId:', id)
      someFailed = true
    }
    if (running.size > 0) return
    tell(someFailed ? 'failed' : 'completed', {
      type: someFailed ? 'error' : 'success',
      autoClose: 5000,
      isLoading: false,
    })
    someFailed = false
  })
}

function downloadBrowser(url: string, id = '') {
  // TODO: Maybe change in the future?
  const element = document.createElement('a')
  element.setAttribute('href', url)
  element.setAttribute('target', '_blank')
  element.setAttribute('download', id)

  element.style.display = 'none'
  document.body.appendChild(element)
  element.click()
  document.body.removeChild(element)

  toast.success(i18n.t('downloads.started'))
}

function downloadDesktop(url: string, id: string) {
  listen()
  running.add(id)
  tell('started', { type: 'default', autoClose: false, isLoading: true })
  window.api.downloadFile({ url, fileId: id })
}

export function useDownload() {
  return { downloadBrowser, downloadDesktop }
}
