import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { usePatientSearch } from '../hooks/usePatients'
import { useMe } from '../hooks/useUsers'
import { getAppointments } from '../api/appointments'
import { can, localDate } from '../utils/workflow'
import { ageSex, fmtShortDate, fmtTime, patientName, personName } from '../utils/format'
import { Icons } from './Icons'
import { LoadError, VisitStatus } from './ui'

interface GlobalSearchModalProps {
  isOpen: boolean
  onClose: () => void
  onOpenNewPatient?: () => void
}
interface Item { id: string; group: string; lead: ReactNode; title: string; sub?: string; end?: ReactNode; go: () => void }

export function GlobalSearchModal(props: GlobalSearchModalProps) {
  return props.isOpen ? createPortal(<SearchPanel {...props} />, document.body) : null
}

function SearchPanel({ onClose, onOpenNewPatient }: GlobalSearchModalProps) {
  const navigate = useNavigate()
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const { data: me } = useMe()
  const seesPatients = can(me, 'view_patients')
  const seesAppointments = can(me, 'view_appointments')
  const { found: patients, isLooking, isError: patientsFailed, refetch } = usePatientSearch(query, seesPatients)
  // The server answers oldest first, so without dates a busy clinic would only ever find its first appointments.
  // Earlier ones are in the patient's chart.
  const [ahead] = useState(() => {
    const until = new Date()
    until.setMonth(until.getMonth() + 3)
    return { start_date: localDate(), end_date: localDate(until), limit: 500 }
  })
  const { data: appointments = [] } = useQuery({ queryKey: ['appointments', ahead], queryFn: () => getAppointments(ahead), enabled: seesAppointments })

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    return () => before?.focus?.()
  }, [])

  const items = useMemo(() => {
    const open = (path: string) => () => { onClose(); navigate(path) }
    const wanted = query.trim().toLowerCase()
    const matches = (...parts: unknown[]) => parts.filter(Boolean).join(' ').toLowerCase().includes(wanted)
    const found: Item[] = []
    if (wanted) {
      patients.slice(0, 6).forEach(p => found.push({
        id: `pat-${p.id}`, group: 'Patients', lead: Icons.user, title: patientName(p), sub: [ageSex(p), p.opd_number, p.contact_number].filter(Boolean).join(', '), go: open(`/patients/${p.id}`),
      }))
      appointments.filter(a => matches(a.patient?.first_name, a.patient?.last_name, a.patient?.opd_number, a.token_number, a.doctor?.username, a.status)).slice(0, 4).forEach(a => found.push({
        id: `apt-${a.id}`, group: 'Appointments from today', lead: <b className="token text-lg">{a.token_number || '–'}</b>, title: patientName(a.patient, `Patient ${a.patient_id}`),
        sub: `${fmtShortDate(a.appointment_time)}, ${fmtTime(a.appointment_time)}, Dr. ${personName(a.doctor?.username)}`, end: <VisitStatus status={a.status} />, go: open(a.patient_id ? `/patients/${a.patient_id}` : '/appointments'),
      }))
    }
    const places = [
      { title: 'New patient', words: 'register add', icon: Icons.plus, need: ['manage_patients'], go: () => { onClose(); if (onOpenNewPatient) onOpenNewPatient(); else navigate('/patients?action=new') } },
      { title: 'Start a consultation', words: 'visit note prescription', icon: Icons.note, need: ['manage_clinical'], go: open('/visits/new?action=start') },
      { title: 'Today', words: 'queue worklist dashboard waiting', icon: Icons.today, need: ['view_appointments'], go: open('/today') },
      { title: 'Appointments', words: 'book calendar schedule walk-in', icon: Icons.calendar, need: ['view_appointments'], go: open('/appointments') },
      { title: 'Labs', words: 'orders results tests reports', icon: Icons.flask, need: ['view_clinical'], go: open('/labs') },
      { title: 'Pharmacy', words: 'prescriptions medicines dispense', icon: Icons.pill, need: ['view_pharmacy'], go: open('/pharmacy') },
      { title: 'Billing', words: 'invoices payments', icon: Icons.billing, need: ['view_billing'], go: open('/billing') },
      { title: 'Messages', words: 'inbox', icon: Icons.messages, need: [], go: open('/messages') },
    ]
    places.filter(place => place.need.every(permission => can(me, permission)) && (!wanted || matches(place.title, place.words))).forEach(place => found.push({
      id: `go-${place.title}`, group: 'Go to', lead: place.icon, title: place.title, go: place.go,
    }))
    return found
  }, [query, patients, appointments, me, navigate, onClose, onOpenNewPatient])

  const current = Math.min(selected, items.length - 1)
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    else if (event.key === 'Tab') event.preventDefault()
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length) setSelected((current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = items[current]
      // The list can still move while patients are looked up, and Enter must not open somebody else's chart.
      if (item && (!isLooking || item.group === 'Go to')) item.go()
    }
  }

  return (
    <div className="overlay !items-start md:pt-[12vh]" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="dialog max-w-[620px] max-md:!rounded-none max-md:!h-full max-md:!max-h-full" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-line px-5">
          <span className="text-mute">{Icons.search}</span>
          <input autoFocus role="combobox" aria-expanded="true" aria-controls="global-search-results" aria-activedescendant={items[current] ? `search-${items[current].id}` : undefined}
            aria-label={seesPatients ? 'Find a patient, appointment or page' : 'Find a page'} placeholder={seesPatients ? 'Name, phone, OPD number or page' : 'Page name'} value={query}
            onChange={event => { setQuery(event.target.value); setSelected(0) }} className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none" />
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose}>Close</button>
        </div>
        <div ref={list} id="global-search-results" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
          {patientsFailed && <LoadError what="patients" onRetry={() => void refetch()} className="m-2" />}
          {isLooking && <p role="status" className="px-3 py-2 text-mute">Looking…</p>}
          {query.trim() && !patientsFailed && !isLooking && !items.some(item => item.group !== 'Go to' || !(seesPatients || seesAppointments)) && <p className="px-3 py-2 text-mute">{seesPatients || seesAppointments ? 'No patient or appointment' : 'No page'} matches “{query.trim()}”.</p>}
          {items.map((item, index) => (
            <div key={item.id}>
              {item.group !== items[index - 1]?.group && <p className="px-3 pt-3 pb-1 text-sm text-mute">{item.group}</p>}
              <button type="button" id={`search-${item.id}`} role="option" tabIndex={-1} aria-selected={index === current} onMouseMove={() => setSelected(index)} onClick={item.go} className="menu-item">
                <span className="grid w-7 flex-none place-items-center text-mute">{item.lead}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.title}</span>{item.sub && <span className="block truncate text-sm text-mute">{item.sub}</span>}</span>
                {item.end}
              </button>
            </div>
          ))}
        </div>
        <p className="hidden border-t border-line px-5 py-2.5 text-sm text-mute md:block">Arrow keys to move, Enter to open, Esc to close</p>
      </div>
    </div>
  )
}
