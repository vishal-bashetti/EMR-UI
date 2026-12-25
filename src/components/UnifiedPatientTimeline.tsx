import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useVitalConfigs } from '../hooks/useVisits'
import { readVitals, rangeStatus } from '../utils/clinical'
import { isSigned, localDate } from '../utils/workflow'
import { fmtDate, fmtDateTime, fmtShortDate, plural, utc } from '../utils/format'
import { LabTestGraph } from './LabTestGraph'
import { Dose, Empty, Notice, RangeFlag, Tabs, VisitStatus } from './ui'
import { Icons } from './Icons'
import type { LabResult, VisitResponse } from '../types'

type TimelineFilter = 'all' | 'visits' | 'labs' | 'medicines'
type Event = { id: string; kind: 'visit'; date: Date; visit: VisitResponse } | { id: string; kind: 'labs'; date: Date; labs: LabResult[] }

const medicinesOf = (visit: VisitResponse) => visit.prescriptions?.flatMap(item => item.items || []) ?? []

interface TimelineProps {
  patientId: number
  visits?: VisitResponse[]
  labs?: LabResult[]
  canAmend?: boolean
  onPrint?: (visit: VisitResponse, type: 'report' | 'prescription') => void
  onEditLab?: (lab: LabResult) => void
  onCorrect?: (visit: VisitResponse) => void
  onSendOrder?: (visit: VisitResponse) => void
}

function Medicines({ visit }: { visit: VisitResponse }) {
  return (
    <ul className="divide-y divide-line">
      {medicinesOf(visit).map((item, index) => (
        <li key={index} className="flex items-center justify-between gap-3 py-2 first:pt-0">
          <span className="min-w-0"><span className="font-medium">{item.name}</span><span className="block text-sm text-mute">{[item.when || 'As directed', item.duration_days && plural(item.duration_days, 'day'), item.details].filter(Boolean).join(', ')}</span></span>
          <Dose morning={item.morning} afternoon={item.afternoon} evening={item.evening} night={item.night} />
        </li>
      ))}
    </ul>
  )
}

const Line = ({ mark, children }: { mark: string; children: ReactNode }) => <><dt className="font-semibold">{mark}</dt><dd className="min-w-0 whitespace-pre-line">{children}</dd></>

function VisitDetail({ patientId, visit, canAmend, onPrint, onCorrect, onSendOrder }: Omit<TimelineProps, 'visits' | 'labs' | 'onEditLab'> & { visit: VisitResponse }) {
  const { data: configs } = useVitalConfigs()
  const { encounter } = visit
  const vitals = readVitals(configs, visit.vitals).filter(item => item.value)
  const signed = isSigned(visit)
  const followup = encounter.followup_date ? fmtDate(encounter.followup_date) : encounter.followup_days ? `In ${plural(encounter.followup_days, 'day')}` : encounter.followup_months ? `In ${plural(encounter.followup_months, 'month')}` : null
  const order = visit.lab_order_intent
  return <>
    <dl className="grid grid-cols-[44px_minmax(0,1fr)] gap-x-2 gap-y-2.5">
      {visit.complaints.length > 0 && <Line mark="C/O">{visit.complaints.map(item => [item.complaint, item.duration && `(${item.duration})`].filter(Boolean).join(' ')).join(', ')}</Line>}
      {(encounter.notes || encounter.quick_notes) && <Line mark="H/O">{[encounter.notes, encounter.quick_notes].filter(Boolean).join('\n')}</Line>}
      {vitals.length > 0 && <Line mark="O/E"><span className="flex flex-wrap gap-x-4">{vitals.map(item => <span key={item.id}><span className="text-mute">{item.label}</span> <b className="font-semibold tabular-nums">{item.value}</b> {item.unit}</span>)}</span></Line>}
      {visit.diagnoses.length > 0 && <Line mark="Dx">{visit.diagnoses.map(item => item.diagnosis).join(', ')}</Line>}
      {(visit.treatments.length > 0 || encounter.advice) && <Line mark="Tx">{[visit.treatments.map(item => item.treatment).join(', '), encounter.advice].filter(Boolean).join('\n')}</Line>}
      {medicinesOf(visit).length > 0 && <Line mark="Rx"><Medicines visit={visit} /></Line>}
      {followup && <Line mark="F/U">{followup}</Line>}
    </dl>
    {order && order.status !== 'ACCEPTED' && (
      <Notice tone="warn" className="mt-3.5" title="The lab order of this visit is not sent yet">{[...order.test_codes, ...order.package_codes].join(', ')}{canAmend && onSendOrder && <> <button type="button" className="link" onClick={() => onSendOrder(visit)}>Send again</button></>}</Notice>
    )}
    {visit.amendments?.map(item => <div key={item.id} className="mt-3.5 rounded-md bg-well px-3.5 py-2.5"><p className="font-semibold">Correction, {fmtDateTime(utc(item.created_at))}</p><p className="text-mute">{item.reason}</p><p className="mt-1 whitespace-pre-line">{item.note}</p></div>)}
    <div className="mt-3.5 -ml-2 flex flex-wrap gap-1">
      {canAmend && !signed && encounter.status !== 'Cancelled' && <Link to={`/visits/new?patient_id=${patientId}&edit=true&encounter_id=${encounter.id}${encounter.appointment_id ? `&appointment_id=${encounter.appointment_id}` : ''}&doctor_id=${encounter.doctor_id}`} className="btn btn-sm ml-2">{Icons.stethoscope}Continue the note</Link>}
      {onPrint && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onPrint(visit, 'report')}>{Icons.print}Print report</button>}
      {onPrint && medicinesOf(visit).length > 0 && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onPrint(visit, 'prescription')}>{Icons.print}Print prescription</button>}
      {canAmend && encounter.status === 'Completed' && onCorrect && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onCorrect(visit)}>{Icons.edit}Add a correction</button>}
    </div>
  </>
}

/** Everything that happened, newest first. Tests ordered on one day are one entry. */
export function UnifiedPatientTimeline({ patientId, visits = [], labs = [], canAmend = false, onPrint, onEditLab, onCorrect, onSendOrder }: TimelineProps) {
  const [filter, setFilter] = useState<TimelineFilter>('all')
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const events = useMemo(() => {
    const days = new Map<string, LabResult[]>()
    labs.forEach(lab => { const day = localDate(new Date(utc(lab.ordered_date))); days.set(day, [...(days.get(day) ?? []), lab]) })
    return [
      ...visits.map(visit => ({ id: `visit-${visit.encounter.id}`, kind: 'visit', date: new Date(utc(visit.encounter.encounter_date)), visit }) as Event),
      ...[...days].map(([day, tests]) => ({ id: `labs-${day}`, kind: 'labs', date: new Date(utc(tests[0].ordered_date)), labs: tests }) as Event),
    ].sort((a, b) => +b.date - +a.date)
  }, [visits, labs])

  const shown = events.filter(event => filter === 'all' || (filter === 'labs' ? event.kind === 'labs' : event.kind === 'visit' && (filter === 'visits' || medicinesOf(event.visit).length > 0)))
  const openFirst = shown.find(event => event.kind === 'visit') ?? shown[0]
  const years = [...new Set(shown.map(event => event.date.getFullYear()))]

  return (
    <div>
      <Tabs label="Show" value={filter} onChange={setFilter} className="px-3" items={[
        { key: 'all', label: 'Everything', count: events.length },
        { key: 'visits', label: 'Visits', count: visits.length },
        { key: 'labs', label: 'Lab tests', count: labs.length },
        { key: 'medicines', label: 'Medicines', count: visits.filter(visit => medicinesOf(visit).length).length },
      ]} />
      {!shown.length && <Empty title={filter === 'all' ? 'Nothing recorded yet' : 'Nothing of this kind recorded'} sub="Visits and lab tests appear here as they happen." />}
      {years.map(year => (
        <section key={year} aria-label={String(year)}>
          <h2 className="px-5 pt-4 pb-1 text-mute max-md:px-4">{year}</h2>
          <ol>
            {shown.filter(event => event.date.getFullYear() === year).map(event => {
              const open = toggled[event.id] ?? event === openFirst
              const visit = event.kind === 'visit' ? event.visit : null
              const title = visit ? visit.encounter.reason || visit.diagnoses.map(item => item.diagnosis).join(', ') || 'Consultation' : (event as { labs: LabResult[] }).labs.map(lab => lab.test_name).join(', ')
              const sub = visit ? (visit.encounter.reason ? visit.diagnoses.map(item => item.diagnosis).join(', ') : '') : plural((event as { labs: LabResult[] }).labs.length, 'lab test')
              return (
                <li key={event.id} className="border-t border-line">
                  <button type="button" aria-expanded={open} aria-controls={`${event.id}-detail`} className="grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-3 text-left hover:bg-well max-md:grid-cols-[52px_minmax(0,1fr)_auto] max-md:px-4" onClick={() => setToggled(now => ({ ...now, [event.id]: !open }))}>
                    <span className="text-mute tabular-nums">{fmtShortDate(event.date)}</span>
                    <span className="min-w-0"><span className="block font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-mute">{sub}</span>}</span>
                    <span className="flex items-center gap-3">{visit && isSigned(visit) ? <span className="status status-ok">{Icons.lock}<span className="max-sm:sr-only">Signed</span></span> : <span className="max-sm:hidden">{visit ? <VisitStatus status={visit.encounter.status === 'Cancelled' || visit.encounter.status === 'No Show' ? visit.encounter.status : visit.encounter.status === 'Waiting' ? 'Waiting for results' : 'Draft'} /> : <VisitStatus status={(event as { labs: LabResult[] }).labs.every(lab => lab.status === 'Completed') ? 'Done' : 'Waiting for results'} />}</span>}
                      <span className={open ? 'rotate-180 text-mute' : 'text-mute'}>{Icons.chevronDown}</span></span>
                  </button>
                  {open && (
                    <div id={`${event.id}-detail`} className="pr-5 pb-4 pl-[96px] max-md:px-4">
                      {visit ? (filter === 'medicines' ? <Medicines visit={visit} /> : <VisitDetail patientId={patientId} visit={visit} canAmend={canAmend} onPrint={onPrint} onCorrect={onCorrect} onSendOrder={onSendOrder} />)
                        : <LabTable patientId={patientId} labs={(event as { labs: LabResult[] }).labs} onEdit={onEditLab} />}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      ))}
    </div>
  )
}

export function LabTable({ patientId, labs, onEdit, showDate }: { patientId: number; labs: LabResult[]; onEdit?: (lab: LabResult) => void; showDate?: boolean }) {
  const edge = showDate ? undefined : '!pl-0'
  return (
    <table className="data-table is-cards">
      <thead><tr><th scope="col" className={edge}>Test</th><th scope="col" className="num">Result</th><th scope="col">Normal</th>{showDate && <th scope="col">Ordered</th>}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>
        {labs.map(lab => (
          <tr key={lab.id} className={showDate ? undefined : 'max-md:!px-0'}>
            <td className={edge}><span className="font-semibold">{lab.test_name}</span>{lab.notes && <span className="block text-sm text-mute">{lab.notes}</span>}</td>
            <td className="num card-side">{lab.result_value ? <><RangeFlag status={rangeStatus(lab.result_value, lab.reference_range)} /> <b className="ml-1 font-semibold">{lab.result_value}</b> {lab.unit}</> : <span className="text-mute">{lab.status === 'Pending' ? 'Waiting' : lab.status}</span>}</td>
            <td className="tabular-nums" data-label="Normal">{lab.reference_range || '—'}</td>
            {showDate && <td className="whitespace-nowrap" data-label="Ordered">{fmtDate(utc(lab.ordered_date))}</td>}
            <td className="whitespace-nowrap max-md:-ml-2">
              <span className="flex items-center justify-end max-md:justify-start"><LabTestGraph patientId={patientId} testName={lab.test_name} referenceRange={lab.reference_range} unit={lab.unit} />
              {onEdit && <button type="button" className="btn btn-quiet btn-sm" aria-label={`${lab.result_value ? 'Change' : 'Enter'} the result of ${lab.test_name}`} onClick={() => onEdit(lab)}>{Icons.edit}{lab.result_value ? 'Change' : 'Enter result'}</button>}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
