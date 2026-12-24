import { useQuery } from '@tanstack/react-query'
import { getChangesSinceLastVisit, type ChangesSinceLastVisit, type MetricChangeItem } from '../api/patientBrain'
import { rangeStatus, vitalLabel } from '../utils/clinical'
import { fmtDate, plural } from '../utils/format'
import { localDate } from '../utils/workflow'
import { cn } from '../utils/cn'
import { Icons } from './Icons'
import { MedicineChange } from './MedicationIntelligenceModal'
import { OpenItems } from './OpenLoopsModal'
import { Loading, LoadError, Modal, Notice, RangeFlag } from './ui'

interface ChangesSinceLastVisitModalProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
}

interface Reading { name: string; value: string; unit?: string; note?: string; range?: 'high' | 'low' | null; change?: MetricChangeItem }

/** Up or down, never "better": a falling sugar can be good or dangerous. */
function Trend({ change }: { change: MetricChangeItem }) {
  const moved = change.direction !== 'stable'
  const check = change.severity === 'worse'
  if (!moved && !check) return null
  const by = Math.abs(Number(change.delta)) || ''
  const words = [moved && `${change.direction === 'increased' ? 'Up' : 'Down'} ${by}`.trim(), check && (moved ? 'check' : 'Check')].filter(Boolean).join(', ')
  return <span className={cn('flag', !check && 'font-normal text-mute')}>{moved && <span className="[&>svg]:size-3.5">{change.direction === 'increased' ? Icons.up : Icons.down}</span>}{words}</span>
}

function Readings({ title, rows }: { title: string; rows: Reading[] }) {
  const urgent = (row: Reading) => row.range || row.change?.severity === 'worse' ? 0 : 1
  return (
    <section>
      <h3 className="mb-1 text-md">{title}</h3>
      <ul className="divide-y divide-line">
        {[...rows].sort((a, b) => urgent(a) - urgent(b)).map((row, index) => (
          <li key={index} className="flex items-baseline justify-between gap-4 py-2 tabular-nums">
            <div className="min-w-0">
              <p className="font-semibold">{row.name}</p>
              {row.note && <p className="text-sm text-mute">{row.note}</p>}
            </div>
            <div className="flex max-w-[60%] flex-wrap items-baseline justify-end gap-x-3 text-right">
              <span>{row.change && `${row.change.previous} to `}<span className="font-semibold">{row.value}</span> {row.unit}</span>
              {row.range ? <RangeFlag status={row.range} /> : row.change && <Trend change={row.change} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** New results with the value before them, abnormal first, then other readings that moved. */
export function ResultChanges({ results, changes, since }: { results: ChangesSinceLastVisit['new_results']; changes: MetricChangeItem[]; since?: string | null }) {
  const others = [...changes]
  const fresh = results.map((result): Reading => {
    const match = others.findIndex(change => change.test_or_vital === result.test_name?.trim() && change.current === String(result.result_value))
    return {
      name: result.test_name,
      value: result.result_value ?? 'No value',
      unit: result.unit,
      note: [result.result_date ? fmtDate(result.result_date.replace(' ', 'T')) : 'Date not recorded', result.reference_range && `normal ${result.reference_range}`].filter(Boolean).join(', '),
      range: rangeStatus(result.result_value, result.reference_range),
      change: match < 0 ? undefined : others.splice(match, 1)[0],
    }
  })
  return <>
    {/* The server counts a visit that was started today as the last one. */}
    {since === localDate() && <Notice tone="warn">The last visit on record is from today. Results and changes from before it are not listed as new.</Notice>}
    {fresh.length ? <Readings title="New results" rows={fresh} /> : <section><h3 className="mb-1 text-md">New results</h3><p className="text-mute">{since ? `No lab results since ${fmtDate(since)}.` : 'No lab results on record.'}</p></section>}
    {others.length > 0 && <Readings title="Latest reading against the one before" rows={others.map(change => ({ name: vitalLabel(change.test_or_vital), value: change.current, change }))} />}
  </>
}

export function ChangesSinceLastVisitModal({ isOpen, onClose, patientId }: ChangesSinceLastVisitModalProps) {
  const { data: changes, isLoading, isError, refetch } = useQuery<ChangesSinceLastVisit>({
    queryKey: ['changesSinceLastVisit', patientId],
    queryFn: () => getChangesSinceLastVisit(patientId),
    enabled: isOpen,
  })
  const ago = changes?.days_since_last_visit
  const others = changes ? [
    ...changes.new_documents.map(item => ({ key: `document-${item.id}`, name: item.title, what: 'New document', date: item.date })),
    ...changes.completed_orders.map(item => ({ key: `closed-${item.id}`, name: item.description, what: item.note || 'Closed', date: item.completed_at })),
  ] : []

  return (
    <Modal open={isOpen} onClose={onClose} title="What changed since the last visit"
      sub={changes && (changes.last_visit_date ? `Last visit ${fmtDate(changes.last_visit_date)}${ago && ago > 0 ? `, ${plural(ago, 'day')} ago` : ''}` : 'No earlier visit, so this is everything on record')}>
      {isLoading ? <Loading rows={5} label="Loading changes…" className="px-0" />
        : isError || !changes ? <LoadError what="the changes" onRetry={() => void refetch()} className="mx-0" />
        : <div className="space-y-5">
          <ResultChanges results={changes.new_results} changes={changes.important_metric_changes} since={changes.last_visit_date} />
          <section>
            <h3 className="mb-1 text-md">Medicines</h3>
            {changes.medication_changes.length
              ? <ul className="divide-y divide-line">{changes.medication_changes.map(item => <MedicineChange key={item.id} name={item.drug_name} action={item.action} dose={[item.old_dose, item.new_dose].filter(Boolean).join(' to ')} reason={item.reason} details={item.reason_details} date={item.created_at} />)}</ul>
              : <p className="text-mute">No medicine changes recorded since then.</p>}
          </section>
          <OpenItems title="Still open" show="open" loops={changes.pending_orders} />
          {others.length > 0 && (
            <section>
              <h3 className="mb-1 text-md">Also since then</h3>
              <ul className="divide-y divide-line">
                {others.map(item => (
                  <li key={item.key} className="flex items-baseline justify-between gap-4 py-2">
                    <div className="min-w-0"><p className="font-semibold">{item.name}</p><p className="text-mute">{item.what}</p></div>
                    <span className="flex-none text-sm text-mute tabular-nums">{fmtDate(item.date)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>}
    </Modal>
  )
}
