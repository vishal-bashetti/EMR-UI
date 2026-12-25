import { Icons } from './Icons'
import { cn } from '../utils/cn'
import { fmtMoney, patientName } from '../utils/format'
import { isPaid } from '../hooks/useBillDesk'
import type { BillDesk } from '../hooks/useBillDesk'
import type { Appointment, Invoice } from '../types'

export function BillSign({ bill }: { bill: Invoice }) {
  return isPaid(bill)
    ? <span className="status status-ok text-sm">{Icons.check}{fmtMoney(bill.amount)} paid</span>
    : <span className="text-sm font-medium text-warn">{fmtMoney(bill.amount)} due</span>
}

/** The next step with the money of one visit: create the bill, collect it, or "paid". */
export function BillAction({ row, desk, quiet }: { row: Appointment; desk: BillDesk; quiet?: boolean }) {
  const name = patientName(row.patient, `Patient ${row.patient_id}`)
  // Nobody pays for a visit that did not take place. The appointment itself still shows a bill, if there is one.
  if (row.status === 'Cancelled' || row.status === 'No Show') return null
  const bill = desk.billOf(row)
  if (bill && (isPaid(bill) || !desk.canBill)) return <BillSign bill={bill} />
  if (bill) return <button type="button" onClick={() => desk.collect(bill, row)} className="btn btn-sm" aria-label={`Collect ${fmtMoney(bill.amount)} from ${name}`}>{Icons.rupee}Collect {fmtMoney(bill.amount)}</button>
  if (!desk.canBill) return null
  // Keeps the place of the button, so the row does not change its shape.
  if (desk.state === 'loading') return <span aria-hidden="true" className="skeleton h-8 w-[107px]" />
  // Without the list of bills nobody knows whether this visit has one, and it must not be billed twice.
  if (desk.state !== 'ready') return null
  return <button type="button" onClick={() => desk.create(row)} className={cn('btn btn-sm', quiet && 'btn-quiet')} aria-label={`Create bill for ${name}`}>{Icons.billing}Create bill</button>
}
