import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'
import { getPatientTrends } from '../../api/patientBrain'
import type { MetricTrendItem, PatientTrends } from '../../api/patientBrain'
import { useLabResults, useRecentLabFindings } from '../../hooks/useLabResults'
import { useVitalConfigs } from '../../hooks/useVisits'
import { TrendChart } from '../../components/TrendChart'
import { Empty, LoadError, Loading, RangeFlag, Sheet } from '../../components/ui'
import { readVitals, rangeStatus, vitalKind, vitalLabel } from '../../utils/clinical'
import type { VitalReading } from '../../utils/clinical'
import { fmtDate, personName, utc } from '../../utils/format'
import { latestPerTest } from '../../utils/labResults'
import { isSigned, localDate } from '../../utils/workflow'
import type { User, VisitResponse } from '../../types'
import { Icons } from '../../components/Icons'

const compare = ({ kind, value, previous, unit }: VitalReading) => {
  if (!previous) return ''
  if (!value) return `${previous} ${unit} last time`
  const step = Number(value) - Number(previous)
  if (kind === 'weight' && Number.isFinite(step)) return Math.abs(step) < 0.1 ? 'No change' : `${step > 0 ? 'Up' : 'Down'} ${Math.abs(step).toFixed(1)} ${unit}`
  return value === previous ? 'No change' : `Was ${previous}`
}

/** The queries come from above. A part that starts its own when it appears would ask again after each failure, and go back to waiting for ever. */
function Vitals({ visits, query }: { visits: VisitResponse[]; query: ReturnType<typeof useVitalConfigs> }) {
  const { data: configs, isError, refetch } = query
  const [latest, before] = visits.filter(visit => visit.vitals.some(vital => vital.value?.trim()))
  const readings = latest ? readVitals(configs, latest.vitals, before?.vitals).filter(item => item.value || item.previous) : []
  // A grown-up's height says nothing new next to the BMI. A child's does, so it stays as soon as it changes.
  const shown = readings.filter(item => item.kind !== 'height' || item.value !== item.previous || !readings.some(other => other.kind === 'bmi' && other.value))
  if (isError) return <Sheet title="Vitals"><LoadError what="vitals" onRetry={() => void refetch()} /></Sheet>
  if (!latest) return <Sheet title="Vitals"><p className="sheet-pad text-mute">No vitals have been recorded yet.</p></Sheet>
  const date = utc(latest.encounter.encounter_date)
  return (
    <Sheet title={localDate(new Date(date)) === localDate() ? 'Vitals today' : `Vitals on ${fmtDate(date)}`} sub={[before && `Compared with ${fmtDate(utc(before.encounter.encounter_date))}.`, !isSigned(latest) && 'This note is not signed yet.'].filter(Boolean).join(' ')}>
      <dl className="sheet-pad grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-x-4 gap-y-4">
        {shown.map(item => (
          <div key={item.id} className="min-w-0">
            <dt className="text-sm text-mute">{item.label}</dt>
            <dd className={item.value ? 'text-[21px] leading-tight font-semibold tabular-nums' : 'text-md leading-7 text-mute'}>{item.value ?? 'Not taken'}{item.value && item.unit && <span className="ml-1 text-sm font-normal text-mute">{item.unit}</span>}</dd>
            <dd className="text-sm text-mute tabular-nums">{compare(item)}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  )
}

const judge = (item: MetricTrendItem) => rangeStatus(item.history.at(-1)?.value, item.reference_range)
/** Results outside the normal range first, then blood pressure, then the rest. Height is left out: it does not trend. */
const rank = (item: MetricTrendItem) => judge(item) ? (item.category === 'lab' ? 0 : 1) : vitalKind(item.metric_name) === 'bp' ? 2 : item.category === 'lab' ? 3 : vitalKind(item.metric_name) === 'weight' ? 4 : 5

function Trends({ trends, isWaiting }: { trends: UseQueryResult<PatientTrends>; isWaiting: boolean }) {
  const [all, setAll] = useState(false)
  const [table, setTable] = useState(false)
  const items = [...(trends.data?.lab_trends ?? []), ...(trends.data?.vital_trends ?? [])].filter(item => item.history.length > 1 && vitalKind(item.metric_name) !== 'height').sort((a, b) => rank(a) - rank(b))
  const shown = all ? items : items.slice(0, 3)
  if (!isWaiting && trends.isSuccess && !items.length) return null

  return (
    <Sheet title="What is changing" actions={!isWaiting && items.length > 0 && <button type="button" className="btn btn-quiet btn-sm -mr-2" onClick={() => setTable(!table)}>{table ? 'Show as charts' : 'Show as table'}</button>}>
      {isWaiting ? <div className="sheet-pad grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-7 gap-y-6" role="status"><span className="sr-only">Loading…</span>{[0, 1, 2].map(item => <span key={item} aria-hidden="true" className="skeleton h-[200px]" />)}</div> : trends.isError ? <LoadError what="the trends" onRetry={() => void trends.refetch()} /> : table ? (
        <table className="data-table is-cards">
          <thead><tr><th scope="col">Test</th><th scope="col" className="num">Latest</th><th scope="col">Before that</th><th scope="col">Normal</th></tr></thead>
          <tbody>{shown.map(item => {
            const latest = item.history.at(-1)!
            return <tr key={item.metric_name}><td className="font-semibold">{vitalLabel(item.metric_name)}</td><td className="num card-side whitespace-nowrap"><RangeFlag status={judge(item)} /> <b className="ml-1 font-semibold">{latest.display_value}</b> {item.unit}<span className="block text-sm text-mute">{fmtDate(latest.date)}</span></td>
              <td className="tabular-nums" data-label="Before:">{item.history.slice(0, -1).reverse().map(point => `${point.display_value} on ${fmtDate(point.date)}`).join(', ')}</td><td className="whitespace-nowrap tabular-nums" data-label="Normal:">{item.reference_range || '—'}</td></tr>
          })}</tbody>
        </table>
      ) : (
        <div className="sheet-pad grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-7 gap-y-6">
          {shown.map(item => (
            <div key={item.metric_name} className="min-w-0">
              <h3>{vitalLabel(item.metric_name)}</h3>
              <p className="mb-1.5 flex items-baseline gap-2"><b className="text-[21px] leading-tight font-semibold tabular-nums">{item.history.at(-1)!.display_value}</b><span className="text-sm text-mute">{item.unit}</span><RangeFlag status={judge(item)} /></p>
              <TrendChart name={vitalLabel(item.metric_name)} range={item.reference_range} unit={item.unit} points={item.history.map(point => ({ date: point.date, value: point.value, label: point.display_value }))} />
            </div>
          ))}
        </div>
      )}
      {!isWaiting && items.length > 3 && <div className="border-t border-line px-2.5 py-1.5"><button type="button" className="btn btn-quiet btn-sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button></div>}
    </Sheet>
  )
}

export function OverviewTab({ patientId, visits, visitsPending, visitsFailed, onRetryVisits, doctors, onPrint, startLink }: {
  patientId: number; visits?: VisitResponse[]; visitsPending: boolean; visitsFailed: boolean; onRetryVisits: () => void; doctors?: User[]
  onPrint: (visit: VisitResponse, type: 'report' | 'prescription') => void; startLink?: string
}) {
  const configs = useVitalConfigs()
  const findings = useRecentLabFindings(patientId)
  const trends = useQuery({ queryKey: ['patientTrends', patientId], queryFn: () => getPatientTrends(patientId) })
  const labs = useLabResults(patientId)
  // Filled in from top to bottom, so nothing moves under the eyes of someone who is already reading.
  // A part that failed counts as settled: it says so itself, and the parts below go on.
  const vitalsWait = visitsPending || configs.isPending
  const trendsWait = vitalsWait || trends.isPending
  const labsWait = trendsWait || findings.isPending || labs.isPending
  const report = labsWait ? undefined : findings.data
  // The summary comes without normal ranges. The lab system's own results are not in this list.
  const rangeOf = (name: string) => report?.source === 'EMR' ? latestPerTest(labs.data).find(lab => lab.result_value && lab.test_name === name)?.reference_range : null
  const last = visits?.find(isSigned)
  const doctor = last && doctors?.find(user => user.id === last.encounter.doctor_id)
  const facts = last ? [
    ['Reason', last.encounter.reason],
    ['Diagnosis', last.diagnoses.map(item => item.diagnosis).join(', ')],
    ['Medicines', last.prescriptions?.flatMap(item => item.items || []).map(item => item.name).join(', ')],
    ['Advice', last.encounter.advice],
    ['Signed by', doctor && `Dr. ${personName(doctor.username)}`],
  ].filter(([, text]) => text) : []

  return (
    <div className="grid gap-4">
      {vitalsWait ? <Sheet title="Vitals" sub={'\u00a0'}><div role="status" className="sheet-pad grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-4"><span className="sr-only">Loading…</span>{[0, 1, 2, 3, 4].map(item => <span key={item} aria-hidden="true" className="skeleton h-[72px]" />)}</div></Sheet> : visitsFailed ? <Sheet title="Visits"><LoadError what="visits and vitals" onRetry={onRetryVisits} /></Sheet> : <Vitals visits={visits ?? []} query={configs} />}
      <Trends trends={trends} isWaiting={trendsWait} />
      <Sheet title="Latest lab results" sub={labsWait ? '\u00a0' : report?.reportedAt ? `${report.source === 'LIS' ? 'From the lab system, ' : ''}${fmtDate(report.reportedAt)}` : undefined} actions={<Link to={`/patients/${patientId}?tab=labs`} className="btn btn-quiet btn-sm -mr-2">All lab results</Link>}>
        {labsWait ? <Loading rows={3} /> : findings.isError ? <LoadError what="the latest lab results" onRetry={() => void findings.refetch()} />
          : report?.results.length ? <ul className="sheet-pad grid gap-x-8 sm:grid-cols-2">{report.results.slice(0, 6).map((lab, index) => <li key={index} className="flex justify-between gap-3 border-t border-line py-2 first:border-t-0 sm:[&:nth-child(2)]:border-t-0"><span>{lab.name}</span><span className="tabular-nums"><RangeFlag status={rangeStatus(lab.value, rangeOf(lab.name))} /> <b className="font-semibold">{lab.value ?? '—'}</b> <span className="text-mute">{lab.unit}</span></span></li>)}</ul>
          : <p className="sheet-pad text-mute">No lab result has come in yet.</p>}
        {report?.source === 'EMR' && report.results.length > 0 && labs.isError && <LoadError what="the normal ranges, so high and low results are not marked here" onRetry={() => void labs.refetch()} />}
      </Sheet>
      {labsWait ? null : last ? (
        <Sheet title={`Last signed visit, ${fmtDate(utc(last.encounter.encounter_date))}`} actions={<button type="button" className="btn btn-quiet btn-sm -mr-2" onClick={() => onPrint(last, 'report')}>{Icons.print}Print</button>}>
          <dl className="sheet-pad grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2">{facts.map(([label, text]) => <div key={label} className="contents"><dt className="text-mute">{label}</dt><dd className="whitespace-pre-line">{text}</dd></div>)}</dl>
        </Sheet>
      ) : visits && !visits.length && (
        <Sheet><Empty title="No visits on record" sub="The first consultation will appear here." action={startLink && <Link to={startLink} className="btn">{Icons.stethoscope}Start consultation</Link>} /></Sheet>
      )}
    </div>
  )
}
