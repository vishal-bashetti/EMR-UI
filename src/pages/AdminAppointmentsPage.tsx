import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppointments } from '../hooks/useAppointments'
import { useMe } from '../hooks/useUsers'
import { can, localDate } from '../utils/workflow'
import { ageSex, fmtDate, fmtDay, fmtTime, patientName, personName, plural } from '../utils/format'
import { cn } from '../utils/cn'
import { Icons } from '../components/Icons'
import { Empty, Loading, LoadError, Notice, PageHead, SearchBox, Sheet, VisitStatus } from '../components/ui'
import type { Appointment } from '../types'

/** The API sends at most this many appointments per request, earliest first. */
const API_LIMIT = 500

export default function AdminAppointmentsPage() {
  const { data: me } = useMe()
  const threeMonthsFromNow = new Date()
  threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3)
  // Asking for these dates only: without them the server sends the oldest appointments of the clinic first.
  const appointments = useAppointments({ start_date: localDate(), end_date: localDate(threeMonthsFromNow) })
  const [search, setSearch] = useState('')

  const upcoming = [...(appointments.data ?? [])].sort((a, b) => +new Date(a.appointment_time) - +new Date(b.appointment_time))

  const wanted = search.trim().toLowerCase()
  const shown = upcoming.filter(row => !wanted || [
    row.patient?.first_name, row.patient?.last_name, row.patient?.opd_number, row.patient?.contact_number, row.doctor?.username, personName(row.doctor?.username), row.status,
  ].filter(Boolean).join(' ').toLowerCase().includes(wanted))
  const days = shown.reduce((map, row) => {
    const day = localDate(new Date(row.appointment_time))
    return map.set(day, [...(map.get(day) ?? []), row])
  }, new Map<string, Appointment[]>())
  const isCut = (appointments.data?.length ?? 0) >= API_LIMIT

  return (
    <div className="page">
      <PageHead title="Next 3 months" sub={appointments.isSuccess ? `${plural(upcoming.length, 'appointment')} from today to ${fmtDate(threeMonthsFromNow)}` : ' '}>
        <Link to="/appointments" className="btn">{Icons.calendar}Open calendar</Link>
      </PageHead>

      <Sheet title="Upcoming appointments" actions={<SearchBox value={search} onChange={setSearch} label="Filter by patient, phone, OPD number, doctor or status" placeholder="Filter this list" className="w-60 max-md:flex-1" />}>
        {isCut && <Notice tone="warn" role="status" className="mx-5 mb-4">Only the first {API_LIMIT} appointments are listed. The calendar shows the later ones.</Notice>}
        {appointments.isPending ? <Loading shape="table" rows={7} label="Loading appointments…" />
          : appointments.isError ? <LoadError what="appointments" onRetry={() => void appointments.refetch()} />
          : upcoming.length === 0 ? (isCut ? null : <Empty title="No appointments in the next 3 months" sub="Appointments appear here as soon as they are booked." />)
          : shown.length === 0 ? <Empty title="No appointments match" action={<button type="button" onClick={() => setSearch('')} className="btn">Show all appointments</button>} />
          : (
            <table className="data-table is-cards">
              <thead><tr><th>Time</th><th>Patient</th><th>Visit</th><th>Doctor</th><th>Status</th></tr></thead>
              {[...days].map(([day, rows]) => (
                <tbody key={day}>
                  <tr className="bg-well"><th scope="rowgroup" colSpan={5} className="border-t border-line !text-base !font-semibold !text-ink max-md:col-span-2 max-md:!border-0 max-md:!p-0 max-md:text-left">{fmtDay(day)}<span className="font-normal text-mute">, {plural(rows.length, 'appointment')}</span></th></tr>
                  {rows.map(row => {
                    const name = patientName(row.patient, 'Patient not known')
                    const isMissed = ['Cancelled', 'No Show'].includes(row.status)
                    return (
                      <tr key={row.id} className={cn(isMissed && 'text-mute')}>
                        <td className="tabular-nums">{fmtTime(row.appointment_time)}</td>
                        <td>
                          {can(me, 'view_patients') ? <Link to={`/patients/${row.patient_id}`} className={cn('link link-ink', isMissed && 'font-normal !text-mute')}>{name}</Link> : <span className="font-semibold">{name}</span>}
                          <span className="block text-sm text-mute">{[ageSex(row.patient), row.patient?.opd_number].filter(Boolean).join(', ')}</span>
                        </td>
                        <td>{row.appointment_type?.name || 'Not recorded'}</td>
                        <td>{row.doctor?.username ? `Dr. ${personName(row.doctor.username)}` : 'Doctor not known'}</td>
                        <td className="card-side"><VisitStatus status={row.status} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          )}
      </Sheet>
    </div>
  )
}
