export const workspacePages = {
  '/dashboard': () => import('./pages/DashboardPage'),
  '/today': () => import('./pages/TodayPage'),
  '/patients': () => import('./pages/PatientsPage'),
  '/patients/:id': () => import('./pages/PatientDetailPage'),
  '/appointments': () => import('./pages/AppointmentsPage'),
  '/admin-appointments': () => import('./pages/AdminAppointmentsPage'),
  '/visits/new': () => import('./pages/ConsultationEntryPage'),
  '/billing': () => import('./pages/BillingPage'),
  '/labs': () => import('./pages/LabDashboardPage'),
  '/pharmacy': () => import('./pages/PharmacyPage'),
  '/reports': () => import('./pages/ReportsPage'),
  '/messages': () => import('./pages/MessagesPage'),
  '/settings': () => import('./pages/SettingsPage'),
}

export function preloadWorkspacePage(to: string) {
  const path = to.split('?')[0] as keyof typeof workspacePages
  return workspacePages[path]?.().catch(() => undefined)
}

/** Gets the code of the other pages while nothing else is going on, so they open at once. Returns how to stop. */
export function preloadWhenIdle(paths: string[]) {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  if (connection?.saveData) return () => undefined
  let stopped = false
  void (async () => {
    for (const path of paths) {
      // Safari has no requestIdleCallback.
      await new Promise<void>(done => { if (window.requestIdleCallback) window.requestIdleCallback(() => done(), { timeout: 5000 }); else setTimeout(done, 1000) })
      if (stopped) return
      await preloadWorkspacePage(path)
    }
  })()
  return () => { stopped = true }
}
