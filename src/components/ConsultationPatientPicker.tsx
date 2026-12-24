import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import { usePatients } from '../hooks/usePatients'
import { useMe } from '../hooks/useUsers'
import { can, consultationPath, localDate, worklistStage } from '../utils/workflow'
import { ageSex, fmtTime, patientName, plural } from '../utils/format'
import { cn } from '../utils/cn'
import { Icons } from './Icons'
import { Empty, Loading, LoadError, Notice, PageHead, SearchBox, Sheet } from './ui'
import type { Appointment, User } from '../types'

const PAGE = 30

/** Today's queue as the Today or Consultations page last loaded it. Nothing is fetched here, and an outdated copy is not shown. */
function useWaitingPatients(me: User | undefined) {
  const client = useQueryClient()
  const today = localDate()
  const doctorId = me?.role?.name?.toLowerCase().includes('doctor') ? me.id : undefined
  const queue = [
    ['appointments', { appointment_date: today, doctor_id: doctorId, limit: 1000 }],
    ['appointments', 'consultations', today],
  ].map(key => client.getQueryState<Appointment[]>(key))
    .filter(state => state?.status === 'success' && !state.isInvalidated)
    .sort((a, b) => b!.dataUpdatedAt - a!.dataUpdatedAt)[0]
  return (queue?.data ?? [])
    .filter(row => worklistStage(row) === 'waiting' && row.encounter_status !== 'Completed' && (!doctorId || row.doctor_id === doctorId))
    .sort((a, b) => a.appointment_time.localeCompare(b.appointment_time) || a.id - b.id)
}

/** The whole row is the target. */
function StartRow({ to, name, facts, lead }: { to: string; name: string; facts: string; lead?: string }) {
  const factsId = `start-${to.replace(/\W+/g, '-')}`
  return (
    <li>
      <Link to={to} aria-label={`Start consultation for ${name}`} aria-describedby={factsId} className="flex min-h-15 items-center gap-4 px-5 py-2.5 hover:bg-well max-md:px-4">
        {lead && <span className="token min-w-10 text-xl" aria-hidden="true">{lead}</span>}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{name}</span>
          <span id={factsId} className="block text-sm text-mute">{facts}</span>
        </span>
        <span className="flex items-center gap-1 font-medium text-pen" aria-hidden="true">Start{Icons.chevronRight}</span>
      </Link>
    </li>
  )
}

export function ConsultationPatientPicker() {
  const { data: me, isPending: userPending } = useMe()
  const box = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE)
  const allowed = can(me, 'manage_clinical') && can(me, 'view_patients')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  // Ready to type on a computer. On a phone the keyboard would cover the list.
  useEffect(() => {
    if (allowed && window.matchMedia?.('(pointer: fine)').matches) box.current?.querySelector('input')?.focus()
  }, [allowed])
  const patients = usePatients(query || undefined, { enabled: allowed, placeholderData: keepPreviousData })
  const waiting = useWaitingPatients(me)

  if (userPending) return <div className="page"><Loading rows={6} label="Loading your permissions…" /></div>
  if (!allowed) return <div className="page"><Notice tone="warn" role="alert">You do not have permission to start consultations.</Notice></div>

  const looking = patients.isPlaceholderData || search.trim() !== query
  const found = patients.data ?? []

  return (
    <div className="page max-w-4xl">
      <PageHead title="New consultation" sub="Choose the patient. Then pick their appointment or add a walk-in.">
        <Link to="/visits/new" className="btn">Back to daily consultations</Link>
      </PageHead>

      <Sheet label="Choose a patient">
        <div ref={box} className="p-5 pb-3 max-md:p-4">
          <SearchBox value={search} onChange={value => { setSearch(value); setVisibleCount(PAGE) }} label="Search patients" placeholder="Name, OPD number or phone" className="[&_input]:min-h-12 [&_input]:text-lg" />
        </div>

        {!search.trim() && waiting.length > 0 && (
          <section aria-labelledby="picker-waiting" className="pb-2">
            <h3 id="picker-waiting" className="px-5 pt-1 pb-2 max-md:px-4">Waiting now</h3>
            <ul className="divide-y divide-line border-y border-line">
              {waiting.map(row => (
                <StartRow key={row.id} to={consultationPath(row)} name={patientName(row.patient, `Patient ${row.patient_id}`)} lead={row.token_number || '–'}
                  facts={[row.token_number && `Token ${row.token_number}`, ageSex(row.patient), row.patient?.opd_number, `booked for ${fmtTime(row.appointment_time)}`].filter(Boolean).join(', ')} />
              ))}
            </ul>
          </section>
        )}

        {patients.isPending ? <Loading rows={6} label="Loading patients…" />
          : patients.isError ? <LoadError what="patients" onRetry={() => void patients.refetch()} />
          : found.length === 0 ? (
            <Empty title={query ? 'No patients match your search.' : 'No patients yet'}
              sub={query.includes(' ') ? 'The search looks at one name at a time. Try only the first name, only the last name, or the phone number.' : undefined}
              action={can(me, 'manage_patients') && <Link className="btn" to="/patients?action=new">Register a new patient</Link>} />
          ) : (
            <section aria-labelledby="picker-all" aria-busy={looking} className={cn(looking && 'opacity-60')}>
              <h3 id="picker-all" aria-live="polite" className="px-5 pt-2 pb-2 max-md:px-4">{looking ? 'Looking…' : query ? `${plural(found.length, 'patient')} found` : 'All patients'}</h3>
              <ul className="divide-y divide-line border-t border-line">
                {found.slice(0, visibleCount).map(patient => (
                  <StartRow key={patient.id} to={`/visits/new?patient_id=${patient.id}&doctor_id=${me?.id}`} name={patientName(patient)}
                    facts={[ageSex(patient), patient.opd_number || `Patient ID ${patient.id}`, patient.contact_number].filter(Boolean).join(', ')} />
                ))}
              </ul>
              {visibleCount < found.length && (
                <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
                  <button type="button" className="btn" onClick={() => setVisibleCount(shown => shown + PAGE)}>Show {PAGE} more</button>
                  <span className="text-mute">{visibleCount} of {found.length} shown</span>
                </div>
              )}
            </section>
          )}
      </Sheet>
    </div>
  )
}
