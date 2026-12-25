import { useState } from 'react'
import { toast } from 'react-toastify'
import { useUpdatePatient } from '../../hooks/usePatients'
import { Field, Modal } from '../../components/ui'
import { patientName } from '../../utils/format'
import type { Patient } from '../../types'
import { Icons } from '../../components/Icons'

export function ContactDialog({ patient, onClose }: { patient: Patient; onClose: () => void }) {
  const update = useUpdatePatient()
  const [form, setForm] = useState({
    contact_number: patient.contact_number || '', email: patient.email || '', address: patient.address || '', language: patient.language || '',
    emergency_contact: patient.emergency_contact || '', emergency_phone: patient.emergency_phone || '',
  })
  const input = (key: keyof typeof form, type = 'text') => ({ className: 'input', type, value: form[key], onChange: (event: { target: { value: string } }) => setForm(now => ({ ...now, [key]: event.target.value })) })
  const save = async () => {
    try {
      await update.mutateAsync({ id: patient.id, data: {
        first_name: patient.first_name, last_name: patient.last_name, gender: patient.gender, dob: patient.dob, blood_group: patient.blood_group || undefined, opd_number: patient.opd_number || undefined,
        contact_number: form.contact_number.trim(), email: form.email.trim() || undefined, address: form.address.trim() || undefined, language: form.language.trim() || undefined,
        emergency_contact: form.emergency_contact.trim() || undefined, emergency_phone: form.emergency_phone.trim() || undefined,
      } })
      toast.success('Contact details saved')
      onClose()
    } catch { /* the reason is shown by the shared error message */ }
  }
  return (
    <Modal onClose={onClose} keepOpen title="Contact details" sub={patientName(patient)}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="contact" className="btn btn-primary" disabled={update.isPending}>{Icons.check}{update.isPending ? 'Saving…' : 'Save details'}</button></>}>
      <form id="contact" className="grid gap-3.5 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void save() }}>
        <Field label="Phone"><input data-autofocus {...input('contact_number', 'tel')} /></Field>
        <Field label="Email"><input {...input('email', 'email')} /></Field>
        <Field label="Address" className="sm:col-span-2"><textarea className="input" value={form.address} onChange={event => setForm(now => ({ ...now, address: event.target.value }))} /></Field>
        <Field label="Language spoken"><input {...input('language')} /></Field>
        <span className="max-sm:hidden" />
        <Field label="Emergency contact"><input {...input('emergency_contact')} /></Field>
        <Field label="Emergency phone"><input {...input('emergency_phone', 'tel')} /></Field>
      </form>
    </Modal>
  )
}
