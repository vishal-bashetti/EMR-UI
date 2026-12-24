import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAllergies, getImmunizations, getMedications, getProblems, getHistoryPrescriptions } from '../api/clinicalHistory'
import { ClinicalHistoryEntry } from './ClinicalHistoryEntry'
import type { HistoryKind } from './ClinicalHistoryEntry'
import { useMe } from '../hooks/useUsers'
import { can } from '../utils/workflow'
import { doseFrom } from '../utils/clinical'
import { fmtDate, plural } from '../utils/format'
import { Dose, LoadError, Loading, Notice, Sheet } from './ui'

function HistorySection({ title, query, empty, children, action, sub }: {
  title: string; query: { isPending: boolean; isError: boolean; refetch: () => unknown }; empty: boolean; children: ReactNode; action?: ReactNode; sub?: string
}) {
  return (
    <Sheet title={title} sub={sub} actions={action}>
      {query.isPending ? <Loading rows={2} /> : query.isError ? <LoadError what={title.toLowerCase()} onRetry={() => void query.refetch()} />
        : empty ? <p className="sheet-pad text-mute">None recorded. Ask the patient.</p>
        : <ul className="sheet-pad divide-y divide-line">{children}</ul>}
    </Sheet>
  )
}

const Row = ({ name, state, children, off }: { name: string; state?: ReactNode; children?: ReactNode; off?: boolean }) => (
  <li className="flex items-start justify-between gap-3 py-2.5 first:pt-1">
    <div className="min-w-0"><p className={off ? 'text-mute' : 'font-semibold'}>{name}</p>{children && <p className="text-sm text-mute">{children}</p>}</div>
    {state && <span className="flex-none text-sm text-mute">{state}</span>}
  </li>
)

export function ClinicalHistory({ patientId }: { patientId: number }) {
  const { data: me } = useMe()
  const prescriptions = useQuery({ queryKey: ['historyPrescriptions', patientId], queryFn: () => getHistoryPrescriptions(patientId) })
  const allergies = useQuery({ queryKey: ['clinicalHistory', patientId, 'allergies'], queryFn: () => getAllergies(patientId) })
  const problems = useQuery({ queryKey: ['clinicalHistory', patientId, 'problems'], queryFn: () => getProblems(patientId) })
  const medications = useQuery({ queryKey: ['clinicalHistory', patientId, 'medications'], queryFn: () => getMedications(patientId) })
  const immunizations = useQuery({ queryKey: ['clinicalHistory', patientId, 'immunizations'], queryFn: () => getImmunizations(patientId) })
  const activeAllergies = allergies.data?.filter(item => item.status === 'Active') ?? []
  const add = (kind: HistoryKind) => can(me, 'manage_clinical') && <ClinicalHistoryEntry key={`${kind}-${patientId}`} patientId={patientId} kind={kind} />
  const issued = [...(prescriptions.data ?? [])].filter(item => item.items.length).sort((a, b) => b.date_prescribed.localeCompare(a.date_prescribed) || b.id - a.id)

  return (
    <div className="grid gap-4" aria-label="Clinical history">
      {!allergies.isPending && !activeAllergies.length && (
        <Notice tone="warn">{allergies.isError ? 'Allergy records could not be loaded. Confirm directly with the patient.' : 'Allergy status has not been explicitly reviewed. No recorded allergy does not mean no known allergies.'}</Notice>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
        <HistorySection title="Allergies" query={allergies} empty={!allergies.data?.length} action={add('allergy')}>
          {allergies.data?.map(item => <Row key={item.id} name={item.allergen} off={item.status !== 'Active'} state={item.status === 'Active' ? item.severity : item.status}>{item.reaction && `Reaction: ${item.reaction}`}</Row>)}
        </HistorySection>
        <HistorySection title="Medicines" query={medications} empty={!medications.data?.length} action={add('medication')}>
          {medications.data?.map(item => {
            const dose = doseFrom(item.frequency)
            return <Row key={item.id} name={item.drug_name} off={item.status !== 'Active'} state={<span className="grid justify-items-end gap-1">{dose && <Dose {...dose} />}{item.status !== 'Active' && item.status}</span>}>{[item.dosage, item.route, !dose && item.frequency].filter(Boolean).join(', ')}</Row>
          })}
        </HistorySection>
        </div>
        <div className="grid gap-4">
        <HistorySection title="Medical problems" query={problems} empty={!problems.data?.length} action={add('problem')}>
          {problems.data?.map(item => <Row key={item.id} name={item.title} off={item.status === 'Resolved'} state={item.status}>{[item.onset_date && `Since ${fmtDate(item.onset_date)}`, item.icd_code && `ICD ${item.icd_code}`].filter(Boolean).join(', ')}</Row>)}
        </HistorySection>
        <HistorySection title="Vaccines" query={immunizations} empty={!immunizations.data?.length} action={add('immunization')}>
          {immunizations.data?.map(item => <Row key={item.id} name={item.vaccine_name} state={fmtDate(item.administered_date)}>{[item.lot_number && `Lot ${item.lot_number}`, item.site, item.notes].filter(Boolean).join(', ')}</Row>)}
        </HistorySection>
        </div>
      </div>
      <Sheet title="Prescriptions from consultations" sub="Confirm current use with the patient.">
        {prescriptions.isPending ? <Loading rows={3} /> : prescriptions.isError ? <LoadError what="past prescriptions" onRetry={() => void prescriptions.refetch()} />
          : !issued.length ? <p className="sheet-pad text-mute">No medicine has been prescribed here yet.</p>
          : issued.map((item, index) => (
            <details key={item.id} open={index === 0} className="border-t border-line px-5 py-3 first-of-type:border-t-0 max-md:px-4">
              <summary><span className="font-semibold">{fmtDate(item.date_prescribed)}</span> <span className="text-mute">{plural(item.items.length, 'medicine')}, prescription {item.id}{item.status && `, ${item.status.toLowerCase()}`}</span></summary>
              <ul className="mt-1.5 divide-y divide-line">
                {item.items.map(medicine => (
                  <li key={medicine.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0"><span className="font-medium">{medicine.molecule || medicine.name || 'Unnamed medicine'}</span><span className="block text-sm text-mute">{[medicine.when, medicine.details].filter(Boolean).join(', ')}</span></span>
                    <Dose morning={medicine.morning} afternoon={medicine.afternoon} evening={medicine.evening} night={medicine.night} />
                  </li>
                ))}
              </ul>
            </details>
          ))}
      </Sheet>
    </div>
  )
}
