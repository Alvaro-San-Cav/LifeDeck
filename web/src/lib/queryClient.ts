import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
  },
})

/** Claves de caché compartidas entre features. */
export const queryKeys = {
  habits: ['habits'] as const,
  logs: (from: string, to: string) => ['habit_logs', from, to] as const,
  logsAll: ['habit_logs'] as const,
  goals: ['goals'] as const,
  profile: ['profile'] as const,
}
