import { QueryClient } from '@tanstack/react-query'
import { goodFor } from '@/library/keys'
import { retryPageLoad } from '@/utils/pageLoad'

export const queryClient = new QueryClient({
  defaultOptions: {
    // 'always': without a network a request fails at once and says so, instead
    // of waiting silently (a server on this computer or at home still works).
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      refetchOnWindowFocus: false,
      staleTime: goodFor(0),
      retry: retryPageLoad,
      retryDelay: 1000,
    },
  },
})
