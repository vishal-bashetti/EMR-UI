import { useQuery } from '@tanstack/react-query'
import { getMedicationIntelligence, type MedicationIntelligence } from '../api/patientBrain'
import { fmtDate } from '../utils/format'
import { Empty, Loading, LoadError, Modal } from './ui'

interface MedicationIntelligenceModalProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
  drugName?: string
}

const ACTIONS: Record<string, string> = { dose_increased: 'dose raised', dose_decreased: 'dose lowered' }

/** One change to a medicine and why it was made: "Metformin dose raised, 500 mg to 1000 mg". */
export function MedicineChange({ name, action, dose, reason, details, date }: { name?: string; action: string; dose?: string; reason?: string | null; details?: string | null; date: string }) {
  const what = ACTIONS[action] ?? action.replace(/_/g, ' ')
  return (
    <li className="flex items-baseline justify-between gap-4 py-2">
      <div className="min-w-0">
        <p><span className="font-semibold first-letter:capitalize inline-block">{[name, what].filter(Boolean).join(' ')}</span>{dose && <span className="tabular-nums">, {dose.replace(/\s*->\s*/g, ' to ')}</span>}</p>
        <p className="text-mute">{reason || details ? <>{reason || details}{reason && details && ` (${details})`}</> : 'No reason recorded'}</p>
      </div>
      <span className="flex-none text-sm text-mute tabular-nums">{fmtDate(date)}</span>
    </li>
  )
}

export function MedicationIntelligenceModal({ isOpen, onClose, patientId, drugName }: MedicationIntelligenceModalProps) {
  const { data: intel, isLoading, isError, refetch } = useQuery<MedicationIntelligence>({
    queryKey: ['medicationIntelligence', patientId, drugName],
    queryFn: () => getMedicationIntelligence(patientId, drugName),
    enabled: isOpen,
  })
  const medicines = [...(intel?.medications ?? [])].sort((a, b) => b.last_changed.localeCompare(a.last_changed))

  return (
    <Modal open={isOpen} onClose={onClose} title="Medicine history" sub={drugName ? `Changes to ${drugName}, and why` : 'What was started, stopped or changed, and why'}>
      {isLoading ? <Loading rows={4} label="Loading medicine history…" className="px-0" />
        : isError || !intel ? <LoadError what="the medicine history" onRetry={() => void refetch()} className="mx-0" />
        : !medicines.length ? <Empty title="No medicine changes recorded" sub="This list holds recorded starts, stops and dose changes. It does not mean the patient takes no medicines." />
        : medicines.map(medicine => {
          const newestFirst = [...medicine.history].reverse()
          const stopped = medicine.status === 'Stopped'
          // The server says "Stopped" even when the medicine was changed again later.
          const changedSince = stopped && newestFirst[0]?.action !== 'stopped'
          return (
            <section key={medicine.drug_name} className="border-t border-line py-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="text-md">{medicine.drug_name}</h3>
                {stopped
                  ? <span className="flag">Stopped {fmtDate(medicine.stopped_at)}{changedSince && ', changed again since'}</span>
                  : <span className="text-mute">{medicine.status}</span>}
              </div>
              <p className="text-mute tabular-nums">{medicine.latest_dose ? `${stopped ? 'Last dose' : 'Dose'} ${medicine.latest_dose}` : 'Dose not recorded'}, started {fmtDate(medicine.started_at)}</p>
              <ul className="mt-1 divide-y divide-line">
                {newestFirst.map((change, index) => <MedicineChange key={index} action={change.action} dose={change.transition} reason={change.reason} details={change.details} date={change.date} />)}
              </ul>
            </section>
          )
        })}
    </Modal>
  )
}
