import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getMedications, getProblems } from '../api/clinicalHistory'
import { getChangesSinceLastVisit, getPatientOpenLoops } from '../api/patientBrain'
import { daysLate, doseFrom, vitalLabel } from '../utils/clinical'
import { fmtShortDate, plural } from '../utils/format'
import { localDate } from '../utils/workflow'
import { Dose, LoadError } from './ui'

function Part({ title, query, children }: { title: string; query: { isPending: boolean; isError: boolean; refetch: () => unknown }; children: ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4 first:border-t-0">
      <h2 className="mb-2">{title}</h2>
      {query.isPending ? <div role="status" className="skeleton h-10"><span className="sr-only">Loading…</span></div>
        : query.isError ? <LoadError what={title.toLowerCase()} onRetry={() => void query.refetch()} className="mx-0 mb-0" /> : children}
    </section>
  )
}

/** What a doctor wants in the corner of the eye while writing: what moved, what is open, what the patient takes. */
export function ConsultationContext({ patientId }: { patientId: number }) {
  const changes = useQuery({ queryKey: ['changesSinceLastVisit', patientId], queryFn: () => getChangesSinceLastVisit(patientId) })
  const loops = useQuery({ queryKey: ['openLoops', patientId], queryFn: () => getPatientOpenLoops(patientId) })
  const problems = useQuery({ queryKey: ['clinicalHistory', patientId, 'problems'], queryFn: () => getProblems(patientId) })
  const medications = useQuery({ queryKey: ['clinicalHistory', patientId, 'medications'], queryFn: () => getMedications(patientId) })
  const activeProblems = problems.data?.filter(item => item.status !== 'Resolved') ?? []
  const activeMedications = medications.data?.filter(item => item.status === 'Active') ?? []
  const open = loops.data?.filter(item => !['completed', 'cancelled'].includes(item.status)) ?? []
  // Once today's note has been saved, the server counts it as the last visit.
  const since = changes.data?.last_visit_date?.slice(0, 10) === localDate() ? null : changes.data?.last_visit_date

  return (
    <div aria-label="Patient context" className="sheet">
      <Part title={since ? `Since ${fmtShortDate(since)}` : 'What changed'} query={changes}>
        {changes.data?.important_metric_changes.length ? (
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5">
            {changes.data.important_metric_changes.map(item => (
              <div key={item.test_or_vital} className="contents">
                <dt>{vitalLabel(item.test_or_vital)}</dt>
                <dd className="text-right tabular-nums"><span className="text-mute">{item.previous} to</span> <b className={item.severity === 'worse' ? 'font-bold text-warn' : 'font-semibold'}>{item.current}</b></dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-mute">{changes.data?.last_visit_date ? 'No result has moved.' : 'No earlier visit to compare with.'}</p>}
      </Part>
      <Part title="Still open" query={loops}>
        {open.length ? (
          <ul className="space-y-1.5">
            {open.slice(0, 6).map(item => {
              const late = daysLate(item.expected_date)
              return <li key={item.id}>{item.description} {late > 0 ? <span className="flag">{plural(late, 'day')} overdue</span> : item.expected_date && <span className="text-sm text-mute">{late === 0 ? 'due today' : `due ${fmtShortDate(item.expected_date)}`}</span>}</li>
            })}
          </ul>
        ) : <p className="text-mute">Nothing is waiting.</p>}
      </Part>
      <Part title="Problems" query={problems}>
        {activeProblems.length ? <ul className="space-y-1">{activeProblems.slice(0, 8).map(item => <li key={item.id}>{item.title}</li>)}</ul> : <p className="text-mute">None recorded.</p>}
      </Part>
      <Part title="Medicines before today" query={medications}>
        {activeMedications.length ? (
          <ul className="space-y-2.5">
            {activeMedications.slice(0, 10).map(item => {
              const dose = doseFrom(item.frequency)
              return <li key={item.id} className="flex items-center justify-between gap-2"><span className="min-w-0">{item.drug_name}<span className="block text-sm text-mute">{[item.dosage, !dose && item.frequency].filter(Boolean).join(', ')}</span></span>{dose && <Dose {...dose} />}</li>
            })}
          </ul>
        ) : <p className="text-mute">None recorded. Ask the patient.</p>}
      </Part>
    </div>
  )
}
