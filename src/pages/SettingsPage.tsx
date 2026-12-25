import { useEffect, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { useMe } from '../hooks/useUsers'
import { can } from '../utils/workflow'
import { cn } from '../utils/cn'
import { Field, Loading, LoadError, Modal, PageHead, Sheet } from '../components/ui'
import ClinicHolidaysSettings from '../components/ClinicHolidaysSettings'
import PickupScheduleSettings from '../components/PickupScheduleSettings'
import ClinicSection from './settings/ClinicSection'
import DrugsSection from './settings/DrugsSection'
import LabCatalogSection from './settings/LabCatalogSection'
import LisSection from './settings/LisSection'
import MessagesSection from './settings/MessagesSection'
import RolesSection from './settings/RolesSection'
import StatusesSection from './settings/StatusesSection'
import UsersSection from './settings/UsersSection'

type TabKey = 'clinic' | 'messages' | 'users' | 'roles' | 'statuses' | 'holidays' | 'pickup' | 'drugs' | 'lab' | 'lis'

interface SectionDef {
  key: TabKey
  labelKey: string
  label: string
  /** Any one of these opens the section. They are the permissions the server asks for. */
  needs: string[]
}

const GROUPS: { title: string; sections: SectionDef[] }[] = [
  { title: 'Clinic', sections: [
    { key: 'clinic', labelKey: 'settings.tabClinic', label: 'Clinic details', needs: ['manage_settings'] },
    { key: 'messages', labelKey: 'settings.tabMessages', label: 'Messages to patients', needs: ['manage_settings'] },
  ] },
  { title: 'People and access', sections: [
    { key: 'users', labelKey: 'settings.tabUsers', label: 'Users', needs: ['manage_users'] },
    { key: 'roles', labelKey: 'settings.tabRoles', label: 'Roles & Permissions', needs: ['manage_users'] },
  ] },
  { title: 'Appointments', sections: [
    { key: 'holidays', labelKey: 'settings.tabHolidays', label: 'Holidays and days off', needs: ['manage_settings'] },
    { key: 'statuses', labelKey: 'settings.tabStatuses', label: 'Appointment statuses', needs: ['view_appointments'] },
  ] },
  { title: 'Prescriptions', sections: [
    { key: 'drugs', labelKey: 'settings.tabDrugs', label: 'Drugs', needs: ['view_clinical'] },
  ] },
  { title: 'Lab', sections: [
    { key: 'lab', labelKey: 'settings.tabLab', label: 'Lab catalog', needs: ['view_clinical'] },
    { key: 'pickup', labelKey: 'settings.tabPickup', label: 'Home sample pickup', needs: ['manage_settings'] },
    { key: 'lis', labelKey: 'settings.tabLis', label: 'Lab system (LIS)', needs: ['manage_users', 'manage_settings'] },
  ] },
]

export default function SettingsPage() {
  const { t } = useTranslation()
  const { data: me, isPending, isError, refetch } = useMe()
  const [params, setParams] = useSearchParams()
  const [unsaved, setUnsaved] = useState(false)
  const [leaveTo, setLeaveTo] = useState<TabKey | null>(null)

  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  const groups = GROUPS
    .map(group => ({ ...group, sections: group.sections.filter(section => section.needs.some(permission => can(me, permission))) }))
    .filter(group => group.sections.length > 0)
  const sections = groups.flatMap(group => group.sections)
  const active = sections.find(section => section.key === params.get('tab')) ?? sections[0]
  const name = (section: SectionDef) => t(section.labelKey, section.label)

  const linkTo = (key: TabKey) => {
    const next = new URLSearchParams(params)
    next.set('tab', key)
    return next
  }
  const open = (key: TabKey) => {
    if (key === active.key) return
    if (unsaved) setLeaveTo(key)
    else setParams(linkTo(key))
  }
  const follow = (event: MouseEvent, key: TabKey) => {
    if (!unsaved || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    open(key)
  }

  const page = (children: ReactNode) => <div className="page"><PageHead title={t('settings.title')} />{children}</div>
  if (isPending) return page(
    <div className="grid items-start gap-4 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-6">
      <div aria-hidden="true" className="grid gap-4 max-lg:hidden">
        {GROUPS.map(group => <div key={group.title} className="grid gap-[25px] px-3 pt-1 pb-2.5"><span className="skeleton h-3 w-20" />{group.sections.map(section => <span key={section.key} className="skeleton h-3.5 w-32" />)}</div>)}
      </div>
      <span aria-hidden="true" className="skeleton h-[68px] lg:hidden" />
      <Sheet title={<span aria-hidden="true" className="skeleton h-4 w-40" />}><Loading rows={8} label="Loading your permissions…" /></Sheet>
    </div>,
  )
  if (!me && isError) return page(<LoadError what="your permissions" onRetry={() => void refetch()} className="mx-0" />)
  if (!active) return page(<Sheet><p role="alert" className="p-5">You do not have permission to change settings.</p></Sheet>)

  return page(
    <div className={cn('grid items-start gap-4', sections.length > 1 && 'lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-6')}>
      {sections.length > 1 && <>
        <nav aria-label="Settings sections" className="sticky top-1.5 grid gap-4 max-lg:hidden">
          {groups.map(group => (
            <div key={group.title}>
              <p className="px-3 pb-1 text-sm text-mute">{group.title}</p>
              {group.sections.map(section => (
                <Link key={section.key} to={{ search: `?${linkTo(section.key)}` }} aria-current={section.key === active.key ? 'page' : undefined} onClick={event => follow(event, section.key)}
                  className="block rounded-[7px] px-3 py-2 text-base text-ink no-underline hover:bg-band aria-[current=page]:bg-sheet aria-[current=page]:font-semibold">{name(section)}</Link>
              ))}
            </div>
          ))}
        </nav>
        <Field label="Section" className="lg:hidden">
          <select className="input" value={active.key} onChange={event => open(event.target.value as TabKey)}>
            {groups.map(group => <optgroup key={group.title} label={group.title}>{group.sections.map(section => <option key={section.key} value={section.key}>{name(section)}</option>)}</optgroup>)}
          </select>
        </Field>
      </>}

      <div className="min-w-0">
        {active.key === 'clinic' && <ClinicSection onUnsaved={setUnsaved} />}
        {active.key === 'messages' && <MessagesSection onUnsaved={setUnsaved} />}
        {active.key === 'users' && <UsersSection />}
        {active.key === 'roles' && <RolesSection />}
        {active.key === 'holidays' && <ClinicHolidaysSettings onUnsaved={setUnsaved} />}
        {active.key === 'statuses' && <StatusesSection canEdit={can(me, 'manage_appointments')} />}
        {active.key === 'drugs' && <DrugsSection canEdit={can(me, 'manage_clinical')} />}
        {active.key === 'lab' && <LabCatalogSection canEdit={can(me, 'manage_clinical')} />}
        {active.key === 'pickup' && <PickupScheduleSettings onUnsaved={setUnsaved} />}
        {active.key === 'lis' && <LisSection canConnect={can(me, 'manage_users')} onUnsaved={setUnsaved} />}
      </div>

      <Modal open={leaveTo !== null} onClose={() => setLeaveTo(null)} title="Leave without saving?" size="sm" footer={<>
        <button type="button" className="btn btn-danger" onClick={() => { if (leaveTo) setParams(linkTo(leaveTo)); setLeaveTo(null) }}>Leave without saving</button>
        <button type="button" className="btn btn-primary" onClick={() => setLeaveTo(null)}>Keep editing</button>
      </>}>
        <p>Your changes in “{name(active)}” are not saved yet.</p>
      </Modal>
    </div>
  )
}
