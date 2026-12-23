import { ServerError } from '@/api/httpClient'

/**
 * react-query's retry, for every request of a page (lib/queryClient.ts): one
 * more try after an error or a lost connection. None when the time limit ran
 * out (that would double the wait; the app asks again by itself when the
 * server is back, service/connection.ts), when the thing doesn't exist or
 * when the login is rejected.
 */
export function retryPageLoad(failureCount: number, error: unknown) {
  if (error instanceof ServerError) {
    if (error.late) return false
    if (error.kind !== 'server' && error.kind !== 'noAnswer') return false
  }
  return failureCount < 1
}
