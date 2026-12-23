import { QueryClient } from '@tanstack/react-query'
import { retryPageLoad } from '@/utils/pageLoad'

export const queryClient = new QueryClient({
  defaultOptions: {
    // 'always': without a network a request fails at once and says so, instead
    // of waiting silently (a server on this computer or at home still works).
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      refetchOnWindowFocus: false,
      retry: retryPageLoad,
      retryDelay: 1000,
    },
  },
})
