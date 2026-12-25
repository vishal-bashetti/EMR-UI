import { QueryClient } from '@tanstack/react-query'

const MINUTE = 60_000

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: MINUTE,              // data stays fresh without constant refetch
      gcTime: 30 * MINUTE,            // going back to a page shows it at once, then it is brought up to date quietly
      refetchOnWindowFocus: false,    // opt-in per query where needed
      refetchInterval: false,         // disable global polling
    },
  },
})

// These change a few times a year. The screens that change them refresh them (see the hooks).
for (const key of ['settings', 'clinicClosures', 'doctors', 'appointmentTypes', 'appointmentStatuses', 'vitalConfigs', 'labCatalog', 'comboCatalog', 'clinicalTemplates', 'roles', 'permissions']) {
  queryClient.setQueryDefaults([key], { staleTime: 10 * MINUTE })
}
