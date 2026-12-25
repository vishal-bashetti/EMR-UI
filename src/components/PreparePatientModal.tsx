import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAllergies, getProblems } from '../api/clinicalHistory'
import { getPatientOpenLoops, getPreparePatientBrief, type PreparePatientBrief } from '../api/patientBrain'
import { fmtDate } from '../utils/format'
import { ResultChanges } from './ChangesSinceLastVisitModal'
import { MedicineChange } from './MedicationIntelligenceModal'
import { OpenItems } from './OpenLoopsModal'
import { AllergyTag, Loading, LoadError, Modal } from './ui'
import { Icons } from './Icons'

interface PreparePatientModalProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
  onAskPG: (prompt?: string) => void
}

function LastPlan({ plan }: { plan: PreparePatientBrief['last_plan'] }) {
  const lines: [string, ReactNode][] = [
    ['Advice', plan.advice],
    ['Treatment', plan.treatments?.join(', ')],
    // The server's "(n doses/day)" misses every dose other than one tablet, so only the names are shown.
    ['Prescribed', plan.prescriptions?.map((item: string) => item.replace(/ \(\d+ doses\/day\)$/, '')).join(', ')],
    ['Follow-up', plan.followup && `after ${plan.followup}`],
  ]
  const written = lines.filter(([, text]) => text)
  return (
    <section>
      <h3 className="mb-1 text-md">Plan from the last visit{plan.date && `, ${fmtDate(plan.date)}`}</h3>
      {written.length
        ? <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">{written.map(([label, text]) => <div key={label} className="contents"><dt className="text-mute">{label}</dt><dd className="whitespace-pre-line">{text}</dd></div>)}</dl>
        : <p className="text-mute">No advice, treatment or prescription was recorded.</p>}
    </section>
  )
}

export function PreparePatientModal({ isOpen, onClose, patientId, onAskPG }: PreparePatientModalProps) {
  const { data: brief, isLoading, isError, refetch } = useQuery<PreparePatientBrief>({
    queryKey: ['preparePatient', patientId],
    queryFn: () => getPreparePatientBrief(patientId),
    enabled: isOpen,
  })
  // The brief mixes in inactive allergies and resolved problems and leaves out some overdue items, so these come from their own lists.
  const allergies = useQuery({ queryKey: ['clinicalHistory', patientId, 'allergies'], queryFn: () => getAllergies(patientId), enabled: isOpen })
  const problems = useQuery({ queryKey: ['clinicalHistory', patientId, 'problems'], queryFn: () => getProblems(patientId), enabled: isOpen })
  const openItems = useQuery({ queryKey: ['openLoops', patientId], queryFn: () => getPatientOpenLoops(patientId), enabled: isOpen })
  const loops = openItems.data ?? (brief && [...brief.overdue_loops, ...brief.pending_loops])

  const patient = brief?.patient
  const facts = [patient?.name, [patient?.age, patient?.gender?.[0]].filter(Boolean).join(' '), patient?.opd_number, patient?.blood_group && `blood group ${patient.blood_group}`]
  const check = brief?.attention_items.filter(item => item.type !== 'overdue_loop') ?? []
  // A change already listed under "Check first" is not repeated below.
  const moved = brief?.since_last_visit_changes.filter(change => !check.some(item => item.detail.includes(`${change.previous} -> ${change.current}`))) ?? []

  return (
    <Modal open={isOpen} onClose={onClose} size="lg" title="Before you see them" sub={facts.filter(Boolean).join(', ')}
      footer={<button type="button" className="btn" onClick={() => {
        onClose()
        onAskPG("Summarize this patient's clinical trajectory")
      }}>{Icons.messages}Ask about this patient</button>}>
      <div className="space-y-5">
        <div>
          <AllergyTag records={allergies.data} isPending={allergies.isPending} isError={allergies.isError} detail />
          {problems.isError ? <LoadError what="the problem list" onRetry={() => void problems.refetch()} className="mx-0 mt-3 mb-0" />
            : problems.data && <p className="mt-2"><span className="text-mute">Problems: </span>{problems.data.filter(problem => problem.status !== 'Resolved').map(problem => problem.title).join(', ') || 'none recorded'}</p>}
        </div>

        {isLoading ? <Loading rows={3} label="Loading the brief…" className="px-0" />
          : (isError || !brief) && <LoadError what="the brief" onRetry={() => void refetch()} className="mx-0 mb-0" />}

        {check.length > 0 && (
          <section>
            <h3 className="mb-1 text-md">Check first</h3>
            <ul className="divide-y divide-line">
              {check.map((item, index) => <li key={index} className="py-2"><p className="font-semibold">{item.title}</p><p className="text-mute tabular-nums">{item.detail.replace(/\s*->\s*/g, ' to ')}</p></li>)}
            </ul>
          </section>
        )}

        {openItems.isError && <LoadError what="the full list of open items" onRetry={() => void openItems.refetch()} className="mx-0 mb-0" />}
        {loops && <OpenItems title="Still open" show="open" loops={loops} empty={!openItems.isPending && !openItems.isError && <p className="text-mute">No tests, referrals or follow-ups are open.</p>} />}

        {brief && <>
          <ResultChanges results={brief.new_completed_reports} changes={moved} since={brief.last_plan?.date} />
          {brief.why_previous_medications_changed.length > 0 && (
            <section>
              <h3 className="mb-1 text-md">Medicine changes, and why</h3>
              <ul className="divide-y divide-line">
                {brief.why_previous_medications_changed.map((item, index) => <MedicineChange key={index} name={item.drug_name} action={item.action} dose={[item.old_dose, item.new_dose].filter(Boolean).join(' to ')} reason={item.reason} details={item.details} date={item.date} />)}
              </ul>
            </section>
          )}
          {brief.last_plan?.visit_id && <LastPlan plan={brief.last_plan} />}
        </>}
      </div>
    </Modal>
  )
}
