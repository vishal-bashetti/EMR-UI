import { useState } from 'react'
import { toast } from 'react-toastify'
import { InvoiceModal } from '../components/InvoiceModal'
import { PaymentModal } from '../components/PaymentModal'
import { useCreateInvoice, useInvoices, useUpdateInvoiceStatus } from './useBilling'
import { usePatients } from './usePatients'
import { useMe } from './useUsers'
import { can } from '../utils/workflow'
import { patientName } from '../utils/format'
import type { Appointment, Invoice } from '../types'

export const isPaid = (bill: Invoice) => bill.status?.toLowerCase() === 'paid'

/**
 * The money side of a list of appointments: what each one owes, a new bill, taking the payment.
 * Today and Appointments share it, so both always say the same. Put `dialogs` at the end of the page.
 */
export function useBillDesk({ start, end, oneDay, enabled = true }: {
  start: string
  end: string
  /** The list is a single day: a bill made that day without an appointment then counts for the visit. */
  oneDay: boolean
  enabled?: boolean
}) {
  const { data: me } = useMe()
  const sees = enabled && can(me, 'view_billing')
  const [billFor, setBillFor] = useState<Appointment | null>(null)
  const [paying, setPaying] = useState<{ bill: Invoice; name: string } | null>(null)
  const invoices = useInvoices(undefined, start, end, { enabled: sees })
  // Only the bill form lists all patients.
  const patients = usePatients(undefined, { enabled: !!billFor && can(me, 'view_patients') })
  const create = useCreateInvoice()
  const pay = useUpdateInvoiceStatus()

  const billOf = (row: Appointment) => {
    const bills = invoices.data?.filter(bill => bill.status?.toLowerCase() !== 'cancelled') ?? []
    const own = bills.filter(bill => bill.appointment_id === row.id)
    const matches = own.length || !oneDay ? own : bills.filter(bill => bill.patient_id === row.patient_id && !bill.appointment_id)
    return matches.find(bill => !isPaid(bill)) ?? matches[0]
  }

  return {
    /** May make bills and take payment. */
    canBill: enabled && can(me, 'manage_billing'),
    state: (!sees ? 'hidden' : invoices.isError ? 'failed' : invoices.isPending ? 'loading' : 'ready') as 'hidden' | 'loading' | 'failed' | 'ready',
    retry: () => void invoices.refetch(),
    billOf,
    create: setBillFor as (row: Appointment) => void,
    collect: (bill: Invoice, row: Appointment) => { pay.reset(); setPaying({ bill, name: patientName(row.patient) }) },
    isOpen: !!billFor || !!paying,
    dialogs: (
      <>
        {billFor && (
          <InvoiceModal
            patients={[...(billFor.patient ? [billFor.patient] : []), ...(patients.data ?? []).filter(patient => patient.id !== billFor.patient?.id)]}
            defaultAppointmentId={billFor.id}
            defaultPatientId={billFor.patient_id}
            suggestCharges
            onRetryPatients={patients.isError ? () => void patients.refetch() : undefined}
            onClose={() => setBillFor(null)}
            onSave={async data => {
              await create.mutateAsync(data)
              toast.success('Bill created')
              setBillFor(null)
            }}
          />
        )}
        {paying && (
          <PaymentModal
            invoiceId={paying.bill.id}
            amount={paying.bill.amount}
            patientName={paying.name}
            isSaving={pay.isPending}
            error={pay.error}
            onClose={() => setPaying(null)}
            onSave={data => pay.mutate({ id: paying.bill.id, data }, { onSuccess: () => { toast.success('Payment saved'); setPaying(null) } })}
          />
        )}
      </>
    ),
  }
}

export type BillDesk = ReturnType<typeof useBillDesk>
