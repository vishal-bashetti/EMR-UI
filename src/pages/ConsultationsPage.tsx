import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getAppointments } from '../api/appointments'
import { cachedAppointments } from '../utils/queryCache'
import { can, consultationPath, localDate } from '../utils/workflow'
import { ageSex, fmtDay, fmtTime, patientName, personName, plural } from '../utils/format'
import { cn } from '../utils/cn'
import { useMe } from '../hooks/useUsers'
import { Icons } from '../components/Icons'
import { Empty, Loading, LoadError, PageHead, SearchBox, Sheet, Tabs, VisitStatus } from '../components/ui'
import type { Appointment } from '../types'

type NoteState = 'new' | 'open' | 'finished'

const noteState = (appointment: Appointment): NoteState => {
  if (['Completed', 'Cancelled', 'No Show'].includes(appointment.status) || appointment.encounter_status === 'Completed') return 'finished'
  return appointment.encounter_id || appointment.status === 'Ongoing' ? 'open' : 'new'
}
const actions: Record<NoteState, { label: string; spoken: string }> = {
  new: { label: 'Start', spoken: 'Start consultation for' },
  open: { label: 'Resume', spoken: 'Resume consultation for' },
  finished: { label: 'Chart', spoken: 'Open the chart of' },
}

export default function ConsultationsPage() {
  const { data: me } = useMe()
  const [date, setDate] = useState(localDate)
  const [state, setState] = useState<NoteState | 'all'>('all')
  const [search, setSearch] = useState('')
  const queryClient = useQueryClient()
  const { data: appointments = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['appointments', 'consultations', date],
    placeholderData: () => cachedAppointments(queryClient, { appointment_date: date }),
    queryFn: async () => {
      // Read every page so busy days are not silently truncated at the API limit.
      const rows = []
      for (let skip = 0; ; skip += 500) {
        const page = await getAppointments({ appointment_date: date, skip, limit: 500 })
        rows.push(...page)
        if (page.length < 500) return rows
      }
    },
  })
  const ordered = useMemo(() => [...appointments].sort((a, b) =>
    a.appointment_time.localeCompare(b.appointment_time) || a.id - b.id
  ), [appointments])
  const visible = ordered.filter(a => {
    const p = a.patient
    const text = [p?.first_name, p?.last_name, p?.opd_number, p?.contact_number,
      a.patient_id, a.token_number, a.doctor?.username, a.appointment_type?.name, a.status].join(' ').toLowerCase()
    return (state === 'all' || noteState(a) === state) && search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word))
  })
  const count = (key: NoteState) => appointments.filter(a => noteState(a) === key).length
  const isToday = date === localDate()

  return (
    <div className="page">
      <PageHead title="Consultations" sub={isLoading || isError ? fmtDay(date) : `${fmtDay(date)}: ${plural(appointments.length, 'patient')}, ${plural(count('open'), 'note')} still open`}>
        {!isToday && <button type="button" onClick={() => setDate(localDate())} className="btn btn-quiet">{Icons.today}Back to today</button>}
        <input type="date" aria-label="Consultation date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value) }} className="input !w-auto max-md:flex-1" />
        {can(me, 'manage_clinical') && can(me, 'view_patients') && <Link to="/visits/new?action=start" className="btn btn-primary">{Icons.stethoscope}New consultation</Link>}
      </PageHead>

      <Sheet label="Consultations of the day">
        <div className="px-5 pt-4 pb-1 max-md:px-4">
          <SearchBox value={search} onChange={setSearch} label="Search consultations" placeholder="Name, OPD number, phone, token, doctor or status" className="max-w-xl" />
        </div>
        <Tabs label="Show" value={state} onChange={setState} items={[
          { key: 'all', label: 'All', count: isLoading ? null : appointments.length },
          { key: 'new', label: 'Not started', count: isLoading ? null : count('new') },
          { key: 'open', label: 'Open notes', count: isLoading ? null : count('open') },
          { key: 'finished', label: 'Finished', count: isLoading ? null : count('finished') },
        ]} />
        <p aria-live="polite" className="sr-only">{isLoading || isError ? '' : `${visible.length} of ${plural(appointments.length, 'consultation')} shown`}</p>

        {isLoading ? <Loading shape="table" rows={7} label="Loading consultations…" />
          : isError ? <LoadError what="consultations" onRetry={() => void refetch()} className="mt-5" />
          : visible.length === 0 ? (
            appointments.length
              ? <Empty title="No consultations match" action={<button type="button" onClick={() => { setSearch(''); setState('all') }} className="btn">Show all consultations</button>} />
              : <Empty title="No consultations for this day." sub="Booked patients and walk-ins appear here." />
          ) : (
            <table className="data-table is-cards has-lead">
              <thead>
                <tr><th>Token</th><th>Patient</th><th>Booked</th><th className="max-lg:hidden">Phone</th><th className="max-[819px]:hidden">Visit</th><th>Doctor</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {visible.map(appointment => {
                  const key = noteState(appointment)
                  const name = patientName(appointment.patient, `Patient ${appointment.patient_id}`)
                  return (
                    <tr key={appointment.id} className={cn(key === 'open' && 'is-on', key === 'finished' && 'text-mute')}>
                      <td className="card-lead"><span className={cn('token text-xl', key === 'open' && 'text-pen', key === 'finished' && 'font-normal')}>{appointment.token_number || '–'}</span></td>
                      <td>
                        <Link to={`/patients/${appointment.patient_id}`} className={cn('link link-ink', key === 'finished' && 'font-normal !text-mute')}>{name}</Link>
                        <span className="block text-sm text-mute">{[ageSex(appointment.patient), appointment.patient?.opd_number].filter(Boolean).join(', ')}</span>
                      </td>
                      <td data-label="Booked" className="tabular-nums">{fmtTime(appointment.appointment_time)}</td>
                      <td className="tabular-nums max-lg:hidden">{appointment.patient?.contact_number || <span className="text-mute">Not recorded</span>}</td>
                      <td className="max-[819px]:hidden">{appointment.appointment_type?.name || 'Consultation'}</td>
                      <td data-label="Dr.">{personName(appointment.doctor?.username, '—')}</td>
                      <td><VisitStatus status={appointment.encounter_status === 'Completed' ? 'Completed' : appointment.status} /></td>
                      <td className="card-side">
                        <Link to={consultationPath(appointment)} className={cn('btn btn-sm', key === 'open' && 'btn-primary', key === 'finished' && 'btn-quiet')} aria-label={`${actions[key].spoken} ${name}`}>{key === 'finished' ? Icons.clipboard : Icons.stethoscope}{actions[key].label}</Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
      </Sheet>
    </div>
  )
}
