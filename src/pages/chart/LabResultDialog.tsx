import { useState } from 'react'
import { toast } from 'react-toastify'
import { useUpdateLabResult } from '../../hooks/useLabResults'
import { Field, Modal } from '../../components/ui'
import { fmtDate, utc } from '../../utils/format'
import { finishedResult } from '../../utils/labResults'
import type { LabResult } from '../../types'
import { Icons } from '../../components/Icons'

export function LabResultDialog({ lab, onClose }: { lab: LabResult; onClose: () => void }) {
  const update = useUpdateLabResult()
  const [value, setValue] = useState(lab.result_value ?? '')
  const [unit, setUnit] = useState(lab.unit ?? '')
  const [range, setRange] = useState(lab.reference_range ?? '')
  const [notes, setNotes] = useState(lab.notes ?? '')

  const save = async () => {
    try {
      await update.mutateAsync({ id: lab.id, data: finishedResult(lab, { result_value: value.trim(), unit: unit.trim() || undefined, reference_range: range.trim() || undefined, notes: notes.trim() || undefined }) })
      toast.success(`${lab.test_name} saved`)
      onClose()
    } catch { /* the reason is shown by the shared error message */ }
  }

  return (
    <Modal onClose={onClose} keepOpen size="sm" title={lab.test_name} sub={`Ordered ${fmtDate(utc(lab.ordered_date))}`}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="lab-result" className="btn btn-primary" disabled={!value.trim() || update.isPending}>{Icons.check}{update.isPending ? 'Saving…' : 'Save result'}</button></>}>
      <form id="lab-result" className="grid grid-cols-2 gap-3.5" onSubmit={event => { event.preventDefault(); void save() }}>
        <Field label="Result" required><input data-autofocus className="input" value={value} onChange={event => setValue(event.target.value)} /></Field>
        <Field label="Unit"><input className="input" value={unit} onChange={event => setUnit(event.target.value)} /></Field>
        <Field label="Normal range" className="col-span-2"><input className="input" value={range} onChange={event => setRange(event.target.value)} placeholder="4.0 to 5.6" /></Field>
        <Field label="Notes" className="col-span-2"><textarea className="input" value={notes} onChange={event => setNotes(event.target.value)} /></Field>
      </form>
      <p className="mt-3 text-mute">Saving marks the test as done. The patient gets a message about it if messages are switched on.</p>
    </Modal>
  )
}
