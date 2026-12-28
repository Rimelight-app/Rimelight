import { Link, useNavigate, useRouteError } from 'react-router-dom'
import { ServerError } from '@/api/httpClient'
import { Button } from '@/app/components/ui/button'
import { useTranslation } from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import { problemText } from '@/service/server-message'
import { useAppStore } from '@/store/app.store'

interface IError {
  status?: number
  data?: string
  message?: string
}

/** The page itself broke (the router has the error), or it isn't there. */
export default function ErrorPage() {
  const { t } = useTranslation()
  const error = useRouteError() as IError | undefined
  const kind = error && error.status !== 404 ? 'broken' : 'notFound'
  const k = 'rimelight.pageErrors'
  // For a report: what broke, in the app's own words.
  const detail = kind === 'broken' && (error?.data ?? error?.message)

  return (
    <div
      className="w-full h-content flex flex-col justify-center items-center px-8 text-center"
      data-testid={kind === 'broken' ? 'page-error' : 'page-not-found'}
      data-kind={kind}
    >
      <h1 className="scroll-m-20 text-4xl font-bold tracking-tight lg:text-5xl">
        {t(`${k}.${kind}Title`)}
      </h1>
      <p className="leading-7 mt-6">{t(`${k}.${kind}Text`)}</p>
      {detail && (
        <p className="mt-2 max-w-xl select-text break-words text-[12px] text-white/50">
          {detail}
        </p>
      )}
      <Link to={ROUTES.LIBRARY.HOME}>
        <Button className="mt-6">{t(`${k}.home`)}</Button>
      </Link>
    </div>
  )
}

/**
 * A page's main request failed (see ServerError): the 404 page above when
 * the thing doesn't exist, otherwise the same look with a way out — Retry
 * for a server or network error, "Log in again" when the server rejects the
 * login.
 */
export function PageLoadError({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const kind = error instanceof ServerError ? error.kind : 'server'

  if (kind === 'notFound') {
    return <ErrorPage />
  }

  const k = 'rimelight.pageErrors'
  const auth = kind === 'auth'

  return (
    <div
      className="w-full h-content flex flex-col justify-center items-center"
      data-testid="page-error"
      data-kind={kind}
    >
      <h1 className="scroll-m-20 text-4xl font-bold tracking-tight lg:text-5xl text-center">
        {t(auth ? `${k}.authTitle` : `${k}.loadTitle`)}
      </h1>

      <p className="leading-7 mt-6 text-center">
        {auth
          ? t(`${k}.authText`)
          : kind === 'noAnswer'
            ? problemText(error)
            : t(`${k}.loadText`)}
      </p>

      <div className="mt-6 flex gap-2">
        {auth ? (
          <Button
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
          <Button onClick={onRetry}>{t(`${k}.retry`)}</Button>
        )}
        <Link to={ROUTES.LIBRARY.HOME}>
          <Button variant="outline">{t(`${k}.home`)}</Button>
        </Link>
      </div>
    </div>
  )
}
