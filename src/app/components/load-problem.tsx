import { CloudAlert, SearchX } from 'lucide-react'
import { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ServerError } from '@/api/httpClient'
import { Button } from '@/app/components/ui/button'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'
import { problemText } from '@/service/server-message'
import { useAppStore } from '@/store/app.store'

/**
 * A part of a page that couldn't be loaded (0.7.5): what failed and the one
 * thing to do about it, in its place on the page. Retry, or signing in again
 * when the server no longer accepts the login. It never takes the focus.
 */
export function LoadProblem({
  title,
  error,
  onRetry,
  busy = false,
  className,
}: {
  title: string
  error: unknown
  onRetry: () => void
  busy?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const auth = error instanceof ServerError && error.kind === 'auth'
  const noAnswer = error instanceof ServerError && error.kind === 'noAnswer'
  const k = 'rimelight.pageErrors'

  return (
    <div
      role="status"
      data-testid="load-problem"
      data-kind={auth ? 'auth' : 'server'}
      className={cn(
        'flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-white/80',
        className,
      )}
    >
      <CloudAlert
        className="size-5 text-white/60"
        strokeWidth={1.75}
        aria-hidden
      />
      <span>
        {auth ? t(`${k}.authTitle`) : title}
        {noAnswer && (
          <span className="block text-white/55">{problemText(error)}</span>
        )}
      </span>
      {auth ? (
        <Button
          size="sm"
          className="rounded-full"
          onClick={() => {
            // Back to the server page with the address and username kept.
            useAppStore.setState((state) => {
              state.data.isServerConfigured = false
            })
            navigate(ROUTES.SERVER_CONFIG)
          }}
        >
          {t(`${k}.logInAgain`)}
        </Button>
      ) : (
        <Button
          size="sm"
          className="rounded-full"
          disabled={busy}
          onClick={onRetry}
        >
          {t(`${k}.retry`)}
        </Button>
      )}
    </div>
  )
}

/** Nothing to show, and why; `children`: the way out, if there is one. */
export function NothingHere({
  title,
  text,
  children,
}: {
  title: string
  text?: string
  children?: ReactNode
}) {
  return (
    <div
      role="status"
      data-testid="nothing-here"
      className="flex flex-col items-center gap-3 py-24 text-center"
    >
      <SearchX className="size-7 text-white/40" strokeWidth={1.5} aria-hidden />
      <p className="max-w-[min(480px,90%)] break-words text-lg font-semibold tracking-tight">
        {title}
      </p>
      {text && <p className="text-sm text-white/60">{text}</p>}
      {children}
    </div>
  )
}

/** Puts the keyboard in the page's own search field, its text selected. */
export function editPageSearch() {
  const input = document.querySelector<HTMLInputElement>('input#search')
  input?.focus()
  input?.select()
}
