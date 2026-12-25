import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import api from '../api/axios'
import { useLabQueue } from '../hooks/useLabResults'
import { getAppointments } from '../api/appointments'
import { getAllergies } from '../api/clinicalHistory'
import { getClinicAttentionQueue } from '../api/patientBrain'
import { useUpdateAppointmentStatus } from '../hooks/useAppointments'
import { useBillDesk } from '../hooks/useBillDesk'
import { useMe } from '../hooks/useUsers'
import { cachedAppointments } from '../utils/queryCache'
import { atFrontDesk, can, consultationPath, localDate, worklistStage } from '../utils/workflow'
import { ageSex, fmtDay, fmtShortDate, fmtTime, patientName, personName, plural } from '../utils/format'
import { cn } from '../utils/cn'
import { Icons } from '../components/Icons'
import { BillAction } from '../components/BillAction'
import { DayLine } from '../components/DayLine'
import { DoctorAttentionQueueModal } from '../components/DoctorAttentionQueueModal'
import { AllergyTag, Empty, Loading, LoadError, PageHead, PageLoading, SearchBox, Sheet, Tabs, VisitStatus } from '../components/ui'
import type { Appointment } from '../types'

type Followup = { encounter_id: number; patient_id: number; patient_name: string; followup_date: string; reason?: string }
type Stage = ReturnType<typeof worklistStage>
type AttentionItem = { patient_id: number; patient_name: string; title: string; detail?: string }

const stageOrder: Record<Stage, number> = { consulting: 0, waiting: 1, scheduled: 2, finished: 3 }
const minutesPast = (row: Appointment, now: Date) => Math.floor((+now - +new Date(row.appointment_time)) / 60_000)
const waited = (minutes: number) => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/** The two patients that matter most right now: the one in the room and the one after. */
function NowCard({ row, kind, clinical }: { row?: Appointment; kind: 'now' | 'next'; clinical: boolean }) {
  const allergies = useQuery({ queryKey: ['clinicalHistory', row?.patient_id, 'allergies'], queryFn: () => getAllergies(row!.patient_id), enabled: !!row && clinical })
  if (!row) return (
    <div className="flex items-center p-5 text-mute">{kind === 'now' ? 'No one is with you.' : 'No one else is waiting.'}</div>
  )
  const facts = [ageSex(row.patient), row.appointment_type?.name?.toLowerCase(), row.last_visit_date ? `last seen ${fmtShortDate(row.last_visit_date)}` : null, kind === 'next' ? `booked for ${fmtTime(row.appointment_time)}` : null]
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-5 p-5">
      <div className={cn('token min-w-12 text-center text-[60px]', kind === 'next' && 'font-medium text-faint')}><span className="sr-only">Token </span>{row.token_number || '–'}</div>
      <div className="min-w-0">
        <p className="text-mute">{kind === 'now' ? 'With you now' : worklistStage(row) === 'waiting' ? 'Next' : 'Next, not here yet'}</p>
        <h2 className="text-xl"><Link to={`/patients/${row.patient_id}`} className="link link-ink !font-bold">{patientName(row.patient)}</Link></h2>
        <p className="text-mute">{facts.filter(Boolean).join(', ')}</p>
        {clinical && <div className="mt-2.5 min-h-[29px]"><AllergyTag records={allergies.data} isPending={allergies.isPending} isError={allergies.isError} /></div>}
        <div className="mt-3.5 flex flex-wrap gap-2">
          {clinical && <Link to={consultationPath(row)} className={cn('btn max-md:flex-1', kind === 'now' && 'btn-primary')}>{Icons.stethoscope}{row.encounter_id ? 'Resume consultation' : 'Start consultation'}</Link>}
          <Link to={`/patients/${row.patient_id}`} className={cn('btn max-md:flex-1', kind === 'next' && clinical && 'btn-quiet')}>{Icons.clipboard}Open chart</Link>
        </div>
      </div>
    </div>
  )
}

/** Holds the place of the two patients above the queue. */
const NowLoading = () => (
  <div aria-hidden="true" className="flex min-h-[199px] gap-5 p-5 md:max-lg:min-h-[266px]"><span className="skeleton h-14 w-12" /><span className="grid flex-1 content-start gap-3 pt-1"><span className="skeleton h-3.5 w-24" /><span className="skeleton h-5 w-44" /><span className="skeleton h-3.5 w-52" /><span className="skeleton mt-6 h-9 w-56" /></span></div>
)

export default function TodayPage() {
  const { data: me, isPending: userPending } = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const now = useNow()
  const [date, setDate] = useState(localDate())
  const [stage, setStage] = useState<Stage | 'all'>('all')
  const [search, setSearch] = useState('')
  const [actionError, setActionError] = useState<{ id: number; message: string } | null>(null)
  const [isAttentionQueueOpen, setIsAttentionQueueOpen] = useState(false)

  const isDoctor = me?.role?.name?.toLowerCase().includes('doctor')
  const desk = atFrontDesk(me)
  const clinical = can(me, 'manage_clinical') && !desk
  const seesClinical = can(me, 'view_clinical')
  const canCheckIn = can(me, 'manage_appointments')
  const isToday = date === localDate()

  const wantedDay = { appointment_date: date, doctor_id: isDoctor ? me?.id : undefined, limit: 1000 }
  const appointments = useQuery({
    queryKey: ['appointments', wantedDay],
    queryFn: () => getAppointments({ appointment_date: date, ...(isDoctor && me?.id ? { doctor_id: me.id } : {}), limit: 1000 }),
    enabled: can(me, 'view_appointments'),
    placeholderData: () => cachedAppointments(queryClient, wantedDay),
    refetchInterval: 30000,
  })
  // The front desk makes the bill here, in the place where a doctor starts the consultation.
  const bills = useBillDesk({ start: date, end: date, oneDay: true, enabled: desk })
  // Turns only for the person who pressed it. The list also refreshes by itself, and that should not show.
  const [isRefreshing, setIsRefreshing] = useState(false)
  const refresh = () => { setIsRefreshing(true); void appointments.refetch().finally(() => setIsRefreshing(false)) }
  const followups = useQuery({
    queryKey: ['followups', date, me?.id],
    queryFn: () => api.get<Followup[]>('/visits/followups/upcoming', {
      params: { start_date: date, end_date: date, ...(isDoctor && me?.id ? { doctor_id: me.id } : {}) }
    }).then(r => r.data),
    enabled: seesClinical,
  })
  // The same list as the Labs page, so going there needs no second download.
  const labOrders = useLabQueue('Pending', { enabled: seesClinical, refetchInterval: false, staleTime: 60_000 })
  const attentionDay = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const attention = useQuery({
    queryKey: ['clinicAttentionQueue', attentionDay, 1],
    queryFn: () => getClinicAttentionQueue(1),
    enabled: clinical,
  })

  const checkin = useUpdateAppointmentStatus()
  const rows = useMemo(() => appointments.data || [], [appointments.data])
  const at = (key: Stage) => rows.filter(row => worklistStage(row) === key).length
  const seen = rows.filter(row => row.status === 'Completed').length
  const left = rows.length - at('finished')

  const filtered = useMemo(() => {
    const wanted = search.trim().toLowerCase()
    return rows.filter(row => (stage === 'all' || worklistStage(row) === stage) && (!wanted || [
      row.patient?.first_name, row.patient?.last_name, row.patient?.opd_number, row.token_number, row.patient?.contact_number, row.status,
    ].filter(Boolean).join(' ').toLowerCase().includes(wanted)))
      .sort((a, b) => stageOrder[worklistStage(a)] - stageOrder[worklistStage(b)] || +new Date(a.appointment_time) - +new Date(b.appointment_time) || Number(a.token_number) - Number(b.token_number))
  }, [rows, stage, search])

  const changeStatus = async (id: number, status = 'Waiting') => {
    setActionError(null)
    try {
      await checkin.mutateAsync({ id, status })
    } catch (error) {
      setActionError({ id, message: isAxiosError(error) ? error.response?.data?.detail || 'Could not check in. Try again.' : 'Could not check in. Try again.' })
    }
  }

  const doctors = new Set(rows.map(row => row.doctor_id)).size
  // With a column for the doctor there is no room for one more, unless the screen is wide.
  const isTight = doctors > 1
  const isLoading = appointments.isLoading
  const showNow = isToday && clinical && (isLoading ? isDoctor : rows.length > 0 && doctors === 1)
  // Not loaded, or failed: no numbers. A 0 would say that nobody is coming.
  const isUnknown = isLoading || !appointments.data
  const count = (key: Stage) => isUnknown ? null : at(key)
  const queue = rows.filter(row => ['waiting', 'scheduled'].includes(worklistStage(row)))
    .sort((a, b) => stageOrder[worklistStage(a)] - stageOrder[worklistStage(b)] || +new Date(a.appointment_time) - +new Date(b.appointment_time))
  const current = rows.find(row => worklistStage(row) === 'consulting')

  const byPatient = (items: AttentionItem[] = []) => [...items.reduce((map, item) => map.set(item.patient_id, [...(map.get(item.patient_id) ?? []), item]), new Map<number, AttentionItem[]>()).values()]
  const decisions = byPatient(attention.data?.needs_decision)
  const checks = byPatient(attention.data?.needs_attention)
  const attentionList = (groups: AttentionItem[][], limit: number) => (
    <ul className="sheet-pad divide-y divide-line">
      {groups.slice(0, limit).map(items => (
        <li key={items[0].patient_id} className="py-2.5 first:pt-0 last:pb-0">
          <Link to={`/patients/${items[0].patient_id}`} className="link">{items[0].patient_name}</Link>
          {items.map((item, index) => <p key={index}>{item.title}{item.detail && <span className="block text-sm text-mute tabular-nums">{item.detail.replace(/\s*->\s*/g, ' to ')}</span>}</p>)}
        </li>
      ))}
    </ul>
  )

  // Doctor, front desk or admin decides what this page looks like.
  if (userPending) return <PageLoading label="Loading the queue…" />

  return (
    <div className="page">
      <PageHead title={isToday ? fmtDay(date) : `Queue for ${fmtDay(date)}`}
        sub={isUnknown ? (isDoctor ? `Dr. ${personName(me?.username)}` : ' ') : rows.length ? `${rows.length} booked, ${seen} seen, ${left} still to see` : 'No appointments'}>
        {!isToday && <button type="button" onClick={() => setDate(localDate())} className="btn btn-quiet">{Icons.today}Back to today</button>}
        <input id="worklist-date" type="date" value={date} onChange={event => setDate(event.target.value || localDate())} className="input !w-auto max-md:flex-1" aria-label="Show another day" />
        {canCheckIn && <button type="button" onClick={() => navigate('/appointments?action=walkin')} className="btn">{Icons.walkIn}Add walk-in</button>}
        {clinical && can(me, 'view_patients') && <button type="button" onClick={() => navigate('/visits/new?action=start')} className="btn">{Icons.stethoscope}New consultation</button>}
      </PageHead>

      {showNow && (
        <section aria-label="Now and next" className="sheet mb-4 grid divide-line max-md:divide-y md:grid-cols-[1.15fr_1fr] md:divide-x">
          {isLoading ? <><NowLoading /><NowLoading /></> : <>
            <NowCard row={current} kind="now" clinical={clinical} />
            <NowCard row={queue[0]} kind="next" clinical={clinical} />
          </>}
        </section>
      )}
      {isLoading ? <div aria-hidden="true" className="sheet mb-4 hidden h-20 md:block" /> : <DayLine rows={rows} now={isToday ? now : null} />}

      <div className={cn('grid items-start gap-4', seesClinical && 'xl:grid-cols-[minmax(0,1fr)_316px]')}>
        <Sheet title={isToday ? 'Patients today' : 'Patients'} actions={<>
          <SearchBox value={search} onChange={setSearch} label="Filter by name, OPD number, token or phone" placeholder="Filter this list" className="w-52 max-md:flex-1" />
          <button type="button" onClick={refresh} className="btn btn-quiet btn-icon" aria-label="Refresh the list" data-tip="Refresh the list"><span className={isRefreshing ? 'animate-spin' : undefined}>{Icons.refresh}</span></button>
        </>}>
          <Tabs label="Show" value={stage} onChange={setStage} items={[
            { key: 'all', label: 'All', count: isUnknown ? null : rows.length },
            { key: 'waiting', label: 'Waiting', count: count('waiting') },
            { key: 'consulting', label: 'With doctor', count: count('consulting') },
            { key: 'scheduled', label: 'Expected', count: count('scheduled') },
            { key: 'finished', label: 'Finished', count: count('finished') },
          ]} />

          {bills.state === 'failed' && <LoadError what="bills" onRetry={bills.retry} className="mt-4 mb-1" />}
          {/* The list also refreshes by itself. When that fails, the patients stay on the screen. */}
          {appointments.isError && appointments.data && <LoadError what="the latest changes. This list may be out of date" onRetry={refresh} className="mt-4 mb-1" />}
          {isLoading ? <Loading shape="table" rows={7} label="Loading the queue…" />
            : appointments.isError && !appointments.data ? <LoadError what="the queue" onRetry={() => void appointments.refetch()} className="mt-5" />
            : filtered.length === 0 ? (
              rows.length === 0
                ? <Empty title="No appointments on this day" sub="Walk-ins and booked patients appear here as soon as they are added." />
                : <Empty title="No patients match" action={<button type="button" onClick={() => { setSearch(''); setStage('all') }} className="btn">Show all patients</button>} />
            ) : (
              <table className="data-table is-cards has-lead">
                <thead>
                  <tr><th>Token</th><th>Patient</th><th>Booked</th><th className={cn(isTight && 'max-2xl:hidden')}>Visit</th>{doctors > 1 && <th>Doctor</th>}<th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {filtered.map(row => {
                    const key = worklistStage(row)
                    const finished = key === 'finished' || row.encounter_status === 'Completed'
                    const past = minutesPast(row, now)
                    return (
                      <tr key={row.id} className={cn(key === 'consulting' && 'is-on', finished && 'text-mute')}>
                        <td className="card-lead"><span className={cn('token text-xl', key === 'consulting' && 'text-pen', finished && 'font-normal')}>{row.token_number || '–'}</span></td>
                        <td>
                          <Link to={`/patients/${row.patient_id}`} className={cn('link link-ink', finished && 'font-normal !text-mute')}>{patientName(row.patient, `Patient ${row.patient_id}`)}</Link>
                          <span className="block text-sm text-mute md:whitespace-nowrap">{[ageSex(row.patient), row.patient?.opd_number].filter(Boolean).join(', ')}</span>
                        </td>
                        <td className="card-hide tabular-nums">{fmtTime(row.appointment_time)}{isTight && <span className="block text-sm text-mute 2xl:hidden">{row.appointment_type?.name}</span>}</td>
                        <td className={cn('card-hide', isTight && 'max-2xl:hidden')}>{row.appointment_type?.name || '—'}</td>
                        {doctors > 1 && <td data-label="Dr.">{personName(row.doctor?.username)}</td>}
                        <td>
                          <VisitStatus status={row.status} />
                          {isToday && key === 'waiting' && past >= 5 && <span className="block text-sm text-warn">{waited(past)} past slot</span>}
                        </td>
                        <td className="card-side">
                          <span className="flex flex-wrap items-center justify-end gap-1.5 max-md:flex-col max-md:items-end">
                            {key === 'scheduled' && canCheckIn && <button type="button" onClick={() => void changeStatus(row.id)} className="btn btn-sm" aria-label={`Check in ${patientName(row.patient)}`}>{Icons.userCheck}Check in</button>}
                            {desk && <BillAction row={row} desk={bills} />}
                            {clinical && !finished && <Link to={consultationPath(row)} className={cn('btn btn-sm', key === 'consulting' ? 'btn-primary' : key === 'scheduled' && canCheckIn && 'btn-quiet max-md:hidden')} aria-label={`${row.encounter_id ? 'Resume' : 'Start'} consultation for ${patientName(row.patient)}`}>{Icons.stethoscope}{row.encounter_id ? 'Resume' : 'Start'}</Link>}
                            {(finished || !clinical) && !desk && <Link to={`/patients/${row.patient_id}?tab=timeline`} className="btn btn-quiet btn-sm" aria-label={`Open the chart of ${patientName(row.patient)}`}>{Icons.clipboard}Chart</Link>}
                          </span>
                          {actionError?.id === row.id && <p role="alert" className="mt-1 text-sm text-alert">{actionError.message}</p>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
        </Sheet>

        {seesClinical && (
          <aside className="grid gap-4">
            {clinical && (
              <Sheet title="Needs your decision" actions={<button type="button" className="btn btn-quiet btn-sm -mr-2" onClick={() => setIsAttentionQueueOpen(true)}>See all</button>}>
                {attention.isPending ? <Loading rows={2} label="Checking today's patients…" className="pt-1" />
                  : attention.isError ? <LoadError what="this list" onRetry={() => void attention.refetch()} />
                  : decisions.length ? attentionList(decisions, 4)
                  : <p className="sheet-pad text-mute">Nothing from the {plural(attention.data?.scanned_patients ?? 0, 'patient')} checked today.</p>}
              </Sheet>
            )}
            <Sheet title="Follow-ups due" sub={isToday ? undefined : fmtShortDate(date)}>
              {followups.isPending ? <Loading rows={2} className="pt-1" />
                : followups.isError ? <LoadError what="follow-ups" onRetry={() => void followups.refetch()} />
                : followups.data.length ? (
                  <ul className="sheet-pad divide-y divide-line">
                    {followups.data.slice(0, 6).map(item => <li key={item.encounter_id} className="py-2.5 first:pt-0 last:pb-0"><Link to={`/patients/${item.patient_id}`} className="link">{item.patient_name}</Link>{item.reason && <p>{item.reason}</p>}</li>)}
                    {followups.data.length > 6 && <li className="pt-2.5 text-mute">and {followups.data.length - 6} more</li>}
                  </ul>
                ) : <p className="sheet-pad text-mute">None due.</p>}
            </Sheet>
            <Sheet title="Lab orders">
              {labOrders.isPending ? <Loading rows={1} className="pt-1 pb-5" />
                : labOrders.isError ? <LoadError what="lab orders" onRetry={() => void labOrders.refetch()} />
                : <p className="sheet-pad">{labOrders.data.length ? <>{plural(labOrders.data.length, 'test')} ordered, no result yet. <Link to="/labs" className="link">Open labs</Link></> : <span className="text-mute">No tests are waiting for a result.</span>}</p>}
            </Sheet>
            {/* Last, because it is only here when there is something, and it arrives late. Higher up it pushed the others down. */}
            {checks.length > 0 && <Sheet title="Worth checking">{attentionList(checks, 4)}</Sheet>}
          </aside>
        )}
      </div>

      {bills.dialogs}
      <DoctorAttentionQueueModal isOpen={isAttentionQueueOpen} onClose={() => setIsAttentionQueueOpen(false)} />
    </div>
  )
}
