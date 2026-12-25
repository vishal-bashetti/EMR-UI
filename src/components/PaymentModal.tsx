import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { errorText } from '../utils/errors'
import { fmtMoney } from '../utils/format'
import { Icons } from './Icons'
import { Field, Modal, Notice } from './ui'

const MODES = [
  { value: 'Cash', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'Card', label: 'Card' },
  { value: 'Insurance', label: 'Insurance' },
  { value: 'Bank Transfer', label: 'Bank transfer' },
]

export function PaymentModal({ invoiceId, amount, patientName, isSaving, error, onClose, onSave }: {
  invoiceId: number
  amount?: number
  patientName?: string
  isSaving?: boolean
  /** The last try was not saved. The dialog stays open, so nothing has to be typed again. */
  error?: unknown
  onClose: () => void
  onSave: (data: { status: string; payment_mode: string; transaction_id: string }) => void
}) {
  const formId = useId()
  const [mode, setMode] = useState('Cash')
  const [txn, setTxn] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (isSaving) return
    onSave({ status: 'Paid', payment_mode: mode, transaction_id: txn })
  }

  return (
    <Modal size="sm" title="Collect payment" sub={patientName ? `${patientName}, invoice ${invoiceId}` : `Invoice ${invoiceId}`} keepOpen={isSaving || !!txn} onClose={() => { if (!isSaving) onClose() }} footer={<>
      <button type="button" onClick={onClose} disabled={isSaving} className="btn">Cancel</button>
      <button type="submit" form={formId} disabled={isSaving} className="btn btn-primary">{Icons.check}{isSaving ? 'Saving…' : 'Save payment'}</button>
    </>}>
      <form id={formId} onSubmit={submit} className="grid gap-4">
        {amount !== undefined && <p className="text-2xl font-semibold tabular-nums">{fmtMoney(amount)}</p>}
        <div role="group" aria-label="Paid by">
          <p className="field-label" aria-hidden="true">Paid by</p>
          <div className="flex flex-wrap gap-2">
            {MODES.map(({ value, label }) => (
              <button key={value} type="button" className="pick" aria-pressed={mode === value} data-autofocus={value === 'Cash' || undefined} onClick={() => setMode(value)}>{label}</button>
            ))}
          </div>
        </div>
        <Field label="Transaction ID or cheque number (optional)">
          <input className="input" value={txn} onChange={event => setTxn(event.target.value)} autoComplete="off" />
        </Field>
        {!!error && !isSaving && <Notice tone="alert" role="alert">{errorText(error, 'The payment was not saved.')}</Notice>}
      </form>
    </Modal>
  )
}
