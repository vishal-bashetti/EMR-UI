import { Link, NavLink, Outlet, useNavigate, Navigate, useLocation } from 'react-router-dom'
import { Suspense, useState, useEffect } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient, useIsMutating } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import useAuthStore from '../store/authStore'
import useThemeStore from '../store/themeStore'
import { useMe } from '../hooks/useUsers'
import { useClinic } from '../hooks/useSettings'
import { useInbox } from '../hooks/useMessages'
import { Icons } from './Icons'
import LanguageSwitcher from './LanguageSwitcher'
import { useWebSocket } from '../hooks/useWebSocket'
import { cn } from '../utils/cn'
import { personName } from '../utils/format'
import { can } from '../utils/workflow'
import { GlobalSearchModal } from './GlobalSearchModal'
import { QuickAddMenu } from './QuickAddMenu'
import HeaderClock from './HeaderClock'
import { Modal, PageLoading } from './ui'
import { useChartPreload } from '../hooks/useChartPreload'
import { remember, remembered } from '../utils/remember'
import { preloadWhenIdle, preloadWorkspacePage } from '../workspacePages'
import type { User } from '../types'

export function Avatar({ name, size = 'md' }: { name?: string; size?: 'sm' | 'md' }) {
  const initials = name ? name.split(/[._\s-]+/).filter(Boolean).map(part => part[0]).join('').toUpperCase().slice(0, 2) : '?'
  return <div aria-hidden="true" className={cn('grid flex-none place-items-center rounded-full bg-band font-semibold text-mute', size === 'sm' ? 'size-8 text-xs' : 'size-10 text-base')}>{initials}</div>
}

export function IndexRedirect() {
  const { data: me, isLoading } = useMe()
  if (isLoading) return <div role="status" className="p-8 text-mute">Loading your workspace…</div>
  if (can(me, 'view_appointments')) return <Navigate to="/today" replace />
  if (can(me, 'view_pharmacy')) return <Navigate to="/pharmacy" replace />
  return <Navigate to="/patients" replace />
}

interface NavItemDef {
  to: string
  labelKey: string
  label: string
  icon: ReactNode
  /** Any one of these is enough. */
  permissions?: string[]
  /** A little space above, to set work, messages and running the clinic apart. */
  gap?: boolean
}

// One entry per page. "Prescriptions" and "Pharmacy", "Dashboard" and "Follow-ups", and
// "Users" and "Settings" used to be separate entries that opened the same page.
const navItems: NavItemDef[] = [
  { to: '/today', labelKey: 'nav.today', label: 'Today', icon: Icons.today, permissions: ['view_appointments'] },
  { to: '/appointments', labelKey: 'nav.appointments', label: 'Appointments', icon: Icons.calendar, permissions: ['view_appointments'] },
  { to: '/patients', labelKey: 'nav.patients', label: 'Patients', icon: Icons.patients, permissions: ['view_patients'] },
  { to: '/visits/new', labelKey: 'nav.consultations', label: 'Consultations', icon: Icons.note, permissions: ['manage_clinical'] },
  { to: '/labs', labelKey: 'nav.labs', label: 'Labs', icon: Icons.flask, permissions: ['view_clinical'] },
  { to: '/pharmacy', labelKey: 'nav.pharmacy', label: 'Pharmacy', icon: Icons.pill, permissions: ['view_pharmacy'] },
  { to: '/messages', labelKey: 'nav.messages', label: 'Messages', icon: Icons.messages, gap: true },
  { to: '/billing', labelKey: 'nav.billing', label: 'Billing', icon: Icons.billing, permissions: ['view_billing'], gap: true },
  { to: '/reports', labelKey: 'nav.reports', label: 'Reports', icon: Icons.reports, permissions: ['view_billing'] },
  { to: '/settings', labelKey: 'nav.settings', label: 'Settings', icon: Icons.settings, permissions: ['manage_settings', 'manage_users'] },
]
const phoneOrder = ['/today', '/appointments', '/patients', '/messages', '/pharmacy', '/billing', '/visits/new', '/labs', '/reports', '/settings']

const isVisible = (item: NavItemDef, me: User | undefined) => {
  if (!me) return false
  if (me.role?.name === 'Admin') return true
  if (item.permissions && !item.permissions.some(permission => can(me, permission))) return false
  if (me.visible_tabs !== undefined) {
    const path = item.to.slice(1)
    if (path === 'today') return me.visible_tabs.includes('dashboard') || me.visible_tabs.includes('today')
    return me.visible_tabs.includes(path)
  }
  const role = me.role?.name?.toLowerCase() || ''
  if (item.to === '/labs') return role.includes('doctor') || role.includes('lab')
  if (item.to === '/pharmacy') return role.includes('doctor') || role.includes('pharmacist') || role.includes('frontdesk')
  if (['/settings', '/reports'].includes(item.to)) return role !== 'frontdesk'
  return true
}

const NARROW_KEY = 'emr-menu-narrow'
const readNarrow = () => { try { return localStorage.getItem(NARROW_KEY) === '1' } catch { return false } }

export default function WorkspaceLayout() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: me, isPending: loadingNavigation, isError: navigationFailed, refetch: reloadNavigation } = useMe()
  const seesPatients = can(me, 'view_patients')
  const { data: loadedClinic } = useClinic()
  const [lastClinic] = useState(() => remembered<{ name?: string; logo_path?: string | null }>('clinic'))
  const clinic = loadedClinic ?? lastClinic
  const { data: inbox } = useInbox({ enabled: !!me })
  const queryClient = useQueryClient()
  const logout = useAuthStore(s => s.logout)
  const { theme, toggle: toggleTheme } = useThemeStore()
  const isMutating = useIsMutating()
  const [isNarrow, setIsNarrow] = useState(readNarrow)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const { pathname, search } = useLocation()
  useWebSocket()
  useChartPreload(me)

  useEffect(() => { if (loadedClinic) remember('clinic', { name: loadedClinic.name, logo_path: loadedClinic.logo_path }) }, [loadedClinic])

  useEffect(() => {
    const handleGlobalShortcuts = (event: KeyboardEvent) => {
      // Ctrl/Cmd + K: search. Alt + C: consultations. Alt + P: pharmacy.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setIsSearchOpen(open => !open)
      }
      if (event.altKey && event.code === 'KeyC') {
        event.preventDefault()
        navigate('/visits/new')
      }
      if (event.altKey && event.code === 'KeyP') {
        event.preventDefault()
        navigate('/pharmacy')
      }
    }
    window.addEventListener('keydown', handleGlobalShortcuts)
    return () => window.removeEventListener('keydown', handleGlobalShortcuts)
  }, [navigate])

  useEffect(() => {
    if (!me) return
    // Settings is large and rarely opened, so it waits until someone points at it.
    const paths = navItems.filter(item => item.to !== '/settings' && isVisible(item, me)).map(item => item.to)
    return preloadWhenIdle(can(me, 'view_patients') ? [...paths, '/patients/:id'] : paths)
  }, [me])

  const handleLogout = () => {
    queryClient.clear()
    logout()
    navigate('/login')
  }
  const toggleNarrow = () => {
    try { localStorage.setItem(NARROW_KEY, isNarrow ? '0' : '1') } catch { /* private window */ }
    setIsNarrow(!isNarrow)
  }

  const logo = clinic?.logo_path ? `/api/${clinic.logo_path.replace(/\\/g, '/')}` : '/logo.png'
  const items = navItems.filter(item => isVisible(item, me)).map(item => ({ ...item, label: t(item.labelKey, item.label) }))
  const unread = inbox?.filter(message => message.status === 'Unread').length ?? 0
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`) || (to === '/today' && pathname === '/dashboard') || (to === '/appointments' && pathname === '/admin-appointments')
  const count = (to: string) => to === '/messages' && unread > 0 ? <span className="nav-count"><span aria-hidden="true">{unread > 99 ? '99+' : unread}</span><span className="sr-only"> {unread} unread</span></span> : null

  const isNote = pathname.startsWith('/visits/new') && new URLSearchParams(search).has('patient_id')
  const isChart = /^\/patients\/\d+/.test(pathname)
  // The note needs the width, so the menu shrinks to icons while one is open.
  const narrow = isNarrow || isNote

  const phoneItems = phoneOrder.map(to => items.find(item => item.to === to)).filter(item => item !== undefined).slice(0, 4)
  const moreItems = items.filter(item => !phoneItems.includes(item))
  const themeLabel = theme === 'dark' ? 'Use light colours' : 'Use dark colours'

  return (
    <div className={cn('app print:block print:h-auto print:overflow-visible', narrow && 'is-narrow', (isNote || isChart) && 'is-patient', isNote && 'has-acts')}>
      <a href="#main-content" className="btn btn-primary sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50">Skip to the page</a>

      <aside className="app-nav print:hidden">
        <div className="app-brand">
          <img src={logo} alt="" onError={event => { if (!event.currentTarget.src.endsWith('/logo.png')) event.currentTarget.src = '/logo.png' }} />
          <span>{clinic?.name || (loadedClinic ? 'SKFB EMR' : '')}</span>
        </div>
        <nav aria-label="Main navigation" className="flex flex-col gap-0.5">
          {loadingNavigation && <div role="status"><span className="sr-only">Loading navigation…</span>{Array.from({ length: 6 }, (_, row) => <span key={row} aria-hidden="true" className="nav-item mb-0.5"><span className="skeleton size-[18px]" /><span className="nav-label skeleton h-3 w-20" /></span>)}</div>}
          {navigationFailed && !me && <button type="button" className="link px-2.5 text-left" onClick={() => void reloadNavigation()}>Retry loading navigation</button>}
          {items.map(({ to, label, icon, gap }) => (
            <NavLink key={to} to={to} aria-label={label} aria-current={isActive(to) ? 'page' : undefined} className={cn('nav-item', gap && 'mt-3.5')}
              onPointerEnter={() => void preloadWorkspacePage(to)} onFocus={() => void preloadWorkspacePage(to)}>
              {icon}<span className="nav-label">{label}</span>{count(to)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 pt-4">
          {me && <div className="nav-person px-2.5 pb-1.5"><p className="truncate text-base font-semibold">{personName(me.username)}</p><p className="truncate text-sm text-mute">{me.role?.name || 'Clinician'}</p></div>}
          <LanguageSwitcher compact />
          {!isNote && <button type="button" className="nav-item nav-collapse" onClick={toggleNarrow} aria-expanded={!isNarrow} aria-label={isNarrow ? 'Widen the menu' : 'Shrink the menu'}>
            {Icons.sidebar}<span className="nav-label">{isNarrow ? 'Widen' : 'Shrink menu'}</span>
          </button>}
          <button type="button" className="nav-item" onClick={handleLogout}>{Icons.logout}<span className="nav-label">{t('nav.signOut', 'Sign out')}</span></button>
        </div>
      </aside>

      <main id="main-content" tabIndex={-1} className="app-main print:block print:overflow-visible">
        <div className="app-top print:hidden">
          <button type="button" className="app-search" onClick={() => setIsSearchOpen(true)} aria-label={seesPatients ? 'Find a patient or page (Ctrl K)' : 'Find a page (Ctrl K)'}>
            {Icons.search}<span className="truncate">{seesPatients ? <>Find a patient<span className="hidden md:inline"> by name, phone or OPD number</span></> : 'Find a page'}</span><kbd className="ml-auto hidden font-sans text-xs md:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2">
            {isMutating > 0 && <span role="status" className="hidden items-center gap-2 text-sm text-mute md:flex"><span className="size-1.5 animate-pulse rounded-full bg-pen" />Saving…</span>}
            <HeaderClock />
            <button type="button" className="btn btn-icon" aria-label={themeLabel} data-tip={themeLabel} onClick={toggleTheme}>{theme === 'dark' ? Icons.sun : Icons.moon}</button>
            <div className="hidden md:block"><QuickAddMenu onOpenNewPatient={() => navigate('/patients?action=new')} /></div>
          </div>
        </div>
        <div className="app-page print:block print:overflow-visible">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <nav aria-label="Main navigation on phone" className="app-phonebar print:hidden">
        {phoneItems.map(({ to, label, icon }) => <Link key={to} to={to} aria-current={isActive(to) ? 'page' : undefined}>{icon}<span className="max-w-full truncate px-0.5">{label}</span>{count(to)}</Link>)}
        <button type="button" onClick={() => setIsMenuOpen(true)} aria-expanded={isMenuOpen} aria-current={moreItems.some(item => isActive(item.to)) ? 'page' : undefined}>{Icons.more}<span>More</span></button>
      </nav>

      <Modal open={isMenuOpen} onClose={() => setIsMenuOpen(false)} title={personName(me?.username, 'Menu')} sub={me?.role?.name} closeLabel="Close menu">
        <div className="-mx-2.5">
          {moreItems.map(({ to, label, icon }) => <Link key={to} to={to} onClick={() => setIsMenuOpen(false)} className="menu-item !min-h-12 text-md">{icon}<span className="flex-1">{label}</span></Link>)}
        </div>
        <div className="mt-4 grid gap-3 border-t border-line pt-4">
          <LanguageSwitcher />
          <button type="button" className="btn" onClick={toggleTheme}>{theme === 'dark' ? Icons.sun : Icons.moon}{themeLabel}</button>
          <button type="button" className="btn" onClick={handleLogout}>{Icons.logout}{t('nav.signOut', 'Sign out')}</button>
        </div>
      </Modal>

      <GlobalSearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} onOpenNewPatient={() => navigate('/patients?action=new')} />
    </div>
  )
}
