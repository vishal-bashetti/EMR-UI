import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { addVisitAmendment } from '../../api/visits'
import { Field, Modal } from '../../components/ui'
import { fmtDate, utc } from '../../utils/format'
import type { VisitResponse } from '../../types'
import { Icons } from '../../components/Icons'

/** A signed note is never changed. A correction is added under it, with the reason and the date. */
export function CorrectionDialog({ visit, patientId, onClose }: { visit: VisitResponse; patientId: number; onClose: () => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const add = useMutation({
    mutationFn: () => addVisitAmendment(visit.encounter.id, { reason: reason.trim(), note: note.trim() }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['visitHistory', patientId] }); onClose() },
  })
  return (
    <Modal onClose={onClose} keepOpen size="sm" title="Add a correction" sub={`To the visit of ${fmtDate(utc(visit.encounter.encounter_date))}. The signed note stays as it is, and a correction cannot be removed.`}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="correction" className="btn btn-primary" disabled={reason.trim().length < 3 || !note.trim() || add.isPending}>{Icons.check}{add.isPending ? 'Saving…' : 'Add correction'}</button></>}>
      <form id="correction" className="grid gap-3.5" onSubmit={event => { event.preventDefault(); add.mutate() }}>
        <Field label="Why" required hint="For example: wrong dose written"><input data-autofocus className="input" maxLength={255} value={reason} onChange={event => setReason(event.target.value)} /></Field>
        <Field label="Correct information" required><textarea className="input min-h-28" value={note} onChange={event => setNote(event.target.value)} /></Field>
      </form>
    </Modal>
  )
}
