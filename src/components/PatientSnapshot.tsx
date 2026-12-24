import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getAllergies, getProblems, getMedications } from '../api/clinicalHistory'
import { AllergyStatus } from './AllergyStatus'
import { Dose, LoadError } from './ui'
import { Icons } from './Icons'
import { doseFrom } from '../utils/clinical'
import type { Patient } from '../types'

const Part = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="border-t border-line px-5 py-4 first:border-t-0"><div className="mb-1.5 flex items-center justify-between gap-3"><h2>{title}</h2>{action}</div>{children}</section>
)
const Waiting = () => <div role="status" className="skeleton h-9"><span className="sr-only">Loading…</span></div>

/** Who this patient is, clinically: allergies, problems, medicines. */
export function PatientSnapshot({ patient, onOpenAssistant }: { patient: Patient; onOpenAssistant?: () => void }) {
  const patientId = patient.id
  const allergies = useQuery({ queryKey: ['clinicalHistory', patientId, 'allergies'], queryFn: () => getAllergies(patientId), enabled: !!patientId })
  const problems = useQuery({ queryKey: ['clinicalHistory', patientId, 'problems'], queryFn: () => getProblems(patientId), enabled: !!patientId })
  const medications = useQuery({ queryKey: ['clinicalHistory', patientId, 'medications'], queryFn: () => getMedications(patientId), enabled: !!patientId })
  const activeAllergies = allergies.data?.filter(item => item.status === 'Active') ?? []
  const activeProblems = problems.data?.filter(item => item.status !== 'Resolved') ?? []
  const activeMedications = medications.data?.filter(item => item.status === 'Active') ?? []

  return (
    <aside aria-label="Patient snapshot" className="sheet">
      <Part title="Medicines">
        {medications.isPending ? <Waiting /> : medications.isError ? <LoadError what="medicines" onRetry={() => void medications.refetch()} className="mx-0 mb-0" />
          : activeMedications.length ? (
            <ul className="space-y-2.5">
              {activeMedications.map(item => {
                const dose = doseFrom(item.frequency)
                return <li key={item.id} className="flex items-center justify-between gap-2"><span className="min-w-0">{item.drug_name}<span className="block text-sm text-mute">{[item.dosage, item.route, !dose && item.frequency].filter(Boolean).join(', ')}</span></span>{dose && <Dose {...dose} />}</li>
              })}
            </ul>
          ) : <p className="text-mute">None recorded. Ask the patient.</p>}
      </Part>
      <Part title="Problems">
        {problems.isPending ? <Waiting /> : problems.isError ? <LoadError what="problems" onRetry={() => void problems.refetch()} className="mx-0 mb-0" />
          : activeProblems.length ? <ul className="space-y-1">{activeProblems.map(item => <li key={item.id} className="flex justify-between gap-3">{item.title}{item.status !== 'Active' && <span className="text-sm text-mute">{item.status}</span>}</li>)}</ul>
          : <p className="text-mute">None recorded.</p>}
      </Part>
      <Part title="Allergies" action={<Link to={`/patients/${patientId}?tab=clinical`} className="link text-sm">Open history</Link>}>
        {!allergies.isPending && !allergies.isError && activeAllergies.length > 0
          ? <ul className="space-y-1.5">{activeAllergies.map(item => <li key={item.id}><span className="font-semibold text-alert">{item.allergen}</span><span className="block text-sm text-mute">{[item.severity, item.reaction].filter(Boolean).join(', ')}</span></li>)}</ul>
          : <p className="text-warn"><AllergyStatus records={allergies.data} isPending={allergies.isPending} isError={allergies.isError} /></p>}
      </Part>
      {onOpenAssistant && <div className="border-t border-line px-2.5 py-2"><button type="button" className="menu-item" onClick={onOpenAssistant}>{Icons.messages}Ask about this patient</button></div>}
    </aside>
  )
}
