import { Link } from 'react-router-dom'
import { useMe } from '../hooks/useUsers'
import { ageOf, ageSex, fmtDate, patientName } from '../utils/format'
import { can } from '../utils/workflow'
import { Modal } from './ui'
import type { Patient } from '../types'
import { Icons } from './Icons'

interface PatientQuickPreviewDrawerProps {
  patient: Patient | null
  onClose: () => void
  /** Shows a delete button. The page asks for confirmation. */
  onDelete?: (patient: Patient) => void
  deleteLabel?: string
}

export function PatientQuickPreviewDrawer({ patient, onClose, onDelete, deleteLabel = 'Delete patient' }: PatientQuickPreviewDrawerProps) {
  const { data: me } = useMe()
  if (!patient) return null

  const age = ageOf(patient.dob)
  const emergency = [patient.emergency_contact, patient.emergency_phone].filter(Boolean).join(', ')
  const facts = [
    { label: 'OPD number', value: patient.opd_number },
    { label: 'Age and gender', value: [age !== null && `${age} years`, patient.gender].filter(Boolean).join(', ') },
    { label: 'Date of birth', value: fmtDate(patient.dob, '') },
    { label: 'Blood group', value: patient.blood_group },
    { label: 'Language', value: patient.language },
    { label: 'Phone', value: patient.contact_number && <a href={`tel:${patient.contact_number}`} className="link">{patient.contact_number}</a> },
    { label: 'Email', value: patient.email },
    { label: 'Address', value: patient.address },
    { label: 'Emergency contact', value: emergency },
    { label: 'Patient ID', value: patient.id },
  ]

  return (
    <Modal placement="side" size="sm" title={patientName(patient)} sub={ageSex(patient)} closeLabel="Close Preview" onClose={onClose} footer={<>
      <Link to={`/patients/${patient.id}`} onClick={onClose} className="btn">{Icons.clipboard}Open chart</Link>
      {can(me, 'manage_clinical') && <Link to={`/visits/new?patient_id=${patient.id}`} onClick={onClose} className="btn btn-primary">{Icons.stethoscope}Start consultation</Link>}
    </>}>
      <dl className="divide-y divide-line">
        {facts.map(({ label, value }) => (
          <div key={label} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2.5">
            <dt className="text-mute">{label}</dt>
            <dd className="[overflow-wrap:anywhere]">{value || <span className="text-mute">Not recorded</span>}</dd>
          </div>
        ))}
      </dl>
      {onDelete && <div className="border-t border-line pt-4"><button type="button" onClick={() => onDelete(patient)} className="btn btn-danger btn-sm">{Icons.trash}{deleteLabel}</button></div>}
    </Modal>
  )
}
