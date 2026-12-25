import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { addHistoryAllergy, addHistoryImmunization, addHistoryMedication, addHistoryProblem } from '../api/clinicalHistory'
import { localDate } from '../utils/workflow'
import { Field, Modal, Notice } from './ui'
import { Icons } from './Icons'

export type HistoryKind = 'allergy' | 'problem' | 'medication' | 'immunization'

interface EntryField { key: string; label: string; required?: boolean; type?: 'date'; options?: string[]; hint?: string }

const FORMS: Record<HistoryKind, { button: string; title: string; sub: string; fields: EntryField[] }> = {
  allergy: {
    button: 'Add allergy', title: 'Record an allergy', sub: 'It shows in red on every screen of this patient, and medicines with this name are stopped for a check.',
    fields: [
      { key: 'name', label: 'Allergic to', required: true, hint: 'Write the medicine the way it is written on a prescription.' },
      { key: 'severity', label: 'How bad', options: ['Mild', 'Moderate', 'Severe'], required: true },
      { key: 'reaction', label: 'What happens' },
    ],
  },
  problem: {
    button: 'Add problem', title: 'Record a medical problem', sub: 'A long-term condition or past illness.',
    fields: [
      { key: 'name', label: 'Problem', required: true },
      { key: 'status', label: 'State now', options: ['Active', 'Chronic', 'Resolved'], required: true },
      { key: 'date', label: 'Since', type: 'date' },
      { key: 'icd', label: 'ICD code' },
    ],
  },
  medication: {
    button: 'Add medicine', title: 'Record a medicine', sub: 'Record a medication the patient reports taking.',
    fields: [{ key: 'name', label: 'Medicine name', required: true }, { key: 'dosage', label: 'Dosage' }, { key: 'frequency', label: 'Frequency' }, { key: 'route', label: 'Route' }],
  },
  immunization: {
    button: 'Add vaccine', title: 'Record a vaccine', sub: 'Record a vaccine already administered to this patient.',
    fields: [{ key: 'name', label: 'Vaccine name', required: true }, { key: 'date', label: 'Given on', required: true, type: 'date' }, { key: 'lot', label: 'Lot number' }, { key: 'site', label: 'Where on the body' }, { key: 'notes', label: 'Notes' }],
  },
}

export function ClinicalHistoryEntry({ patientId, kind }: { patientId: number; kind: HistoryKind }) {
  const form = FORMS[kind]
  const [open, setOpen] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})
  const qc = useQueryClient()
  const mutation = useMutation<unknown>({
    mutationFn: () => {
      const text = (key: string) => fields[key]?.trim() || ''
      if (kind === 'allergy') return addHistoryAllergy(patientId, { allergen: text('name'), severity: text('severity'), reaction: text('reaction') || null, status: 'Active' })
      if (kind === 'problem') return addHistoryProblem(patientId, { title: text('name'), status: text('status'), onset_date: text('date') || null, icd_code: text('icd') || null })
      if (kind === 'medication') return addHistoryMedication(patientId, { drug_name: text('name'), dosage: text('dosage'), frequency: text('frequency'), route: text('route'), status: 'Active' })
      return addHistoryImmunization(patientId, { vaccine_name: text('name'), administered_date: fields.date, lot_number: text('lot'), site: text('site'), notes: text('notes') })
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['clinicalHistory', patientId] }); setFields({}); setOpen(false) },
  })
  const ready = form.fields.every(field => !field.required || fields[field.key]?.trim())
  const id = `history-${kind}`

  return <>
    <button type="button" className="btn btn-quiet btn-sm" onClick={() => { mutation.reset(); setOpen(true) }}>{Icons.plus}{form.button}</button>
    <Modal open={open} onClose={() => setOpen(false)} keepOpen size="sm" title={form.title} sub={form.sub}
      footer={<><button type="button" className="btn" disabled={mutation.isPending} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" form={id} className="btn btn-primary" disabled={mutation.isPending || !ready}>{Icons.check}{mutation.isPending ? 'Saving…' : 'Save record'}</button></>}>
      <form id={id} onSubmit={event => { event.preventDefault(); mutation.mutate() }}>
        <fieldset disabled={mutation.isPending} className="grid gap-3.5 sm:grid-cols-2">
          {form.fields.map((field, index) => (
            <Field key={field.key} label={field.label} required={field.required} hint={field.hint} className={index === 0 ? 'sm:col-span-2' : undefined}>
              {field.options
                ? <select className="input" value={fields[field.key] || ''} onChange={event => setFields(now => ({ ...now, [field.key]: event.target.value }))}><option value="" disabled>Choose</option>{field.options.map(option => <option key={option}>{option}</option>)}</select>
                : <input className="input" type={field.type ?? 'text'} max={field.type === 'date' ? localDate() : undefined} {...(index === 0 ? { 'data-autofocus': true } : {})} value={fields[field.key] || ''} onChange={event => setFields(now => ({ ...now, [field.key]: event.target.value }))} />}
            </Field>
          ))}
        </fieldset>
        {mutation.isError && <Notice tone="alert" role="alert" className="mt-3.5">Could not save this record. Please try again.</Notice>}
      </form>
    </Modal>
  </>
}
