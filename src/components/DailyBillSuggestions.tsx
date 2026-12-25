import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { toast } from 'react-toastify'
import api from '../api/axios'
import { useMe } from '../hooks/useUsers'
import { can, localDate } from '../utils/workflow'
import { fmtDate, fmtMoney } from '../utils/format'
import { Icons } from './Icons'
import { Empty, Loading, LoadError, Modal, Notice, SearchBox, Sheet, Tabs } from './ui'
import type { Invoice } from '../types'

interface Service { service_name: string; quantity: number; unit_price: number; price_missing: boolean }
interface Suggestion {
  patient_id: number; patient_name: string; opd_number: string | null; service_date: string
  items: Service[]; unbilled_items: Service[]; total_amount: number; needs_review: boolean; status: string
  existing_invoices: { id: number; status: string; amount: number }[]
}

const PAGE = 5
const names = (services: Service[]) => services.map(service => service.service_name).join(', ')

/** One line per patient seen on a day, with the services that are not on an invoice yet. */
export default function DailyBillSuggestions({ onViewInvoice, onCreated }: { onViewInvoice: (id: number) => void; onCreated?: (invoice: Invoice) => void }) {
  const [date, setDate] = useState(localDate)
  const [show, setShow] = useState<'open' | 'all'>('open')
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE)
  const [review, setReview] = useState<Suggestion | null>(null)
  const [error, setError] = useState('')
  const { data: me } = useMe()
  const canBill = can(me, 'manage_billing')
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: ['dailyBillSuggestions', date],
    queryFn: () => api.get<Suggestion[]>('/billing/suggestions/daily', { params: { service_date: date } }).then(r => r.data),
  })
  const create = useMutation({
    mutationFn: (s: Suggestion) => api.post<Invoice>('/billing/suggestions/daily', null, { params: { patient_id: s.patient_id, service_date: s.service_date }, quiet: true }),
    onSuccess: async response => {
      setReview(null)
      toast.success('Bill created')
      onCreated?.(response.data)
      await Promise.all([qc.invalidateQueries({ queryKey: ['invoices'] }), qc.invalidateQueries({ queryKey: ['dailyBillSuggestions'] })])
    },
    onError: e => {
      setError(isAxiosError(e) ? e.response?.data?.detail || 'Could not create the bill. Try again.' : 'Could not create the bill. Try again.')
      qc.invalidateQueries({ queryKey: ['dailyBillSuggestions'] })
    },
  })

  const all = query.data ?? []
  const open = all.filter(s => s.unbilled_items.length > 0)
  const matches = (show === 'open' ? open : all).filter(s => [s.patient_name, s.opd_number, s.patient_id, s.status,
    ...s.items.map(i => i.service_name), ...s.existing_invoices.map(i => String(i.id))].join(' ').toLowerCase().includes(search.trim().toLowerCase()))

  return (
    <Sheet title="Bills to make" actions={
      <input type="date" aria-label="Day of the services" value={date} onChange={event => { if (event.target.value) { setDate(event.target.value); setVisibleCount(PAGE) } }} className="input !w-auto" />
    }>
      {query.isLoading ? <Loading rows={3} label="Loading bills to make…" className="pt-1 pb-5" />
        : query.isError ? <LoadError what="the services of this day" onRetry={() => void query.refetch()} />
        : all.length === 0 ? <p className="sheet-pad text-mute">No consultation or lab test is recorded for this day.</p>
        : <>
          <Tabs label="Show" value={show} onChange={key => { setShow(key); setVisibleCount(PAGE) }} items={[
            { key: 'open', label: 'Not billed', count: open.length },
            { key: 'all', label: 'All', count: all.length },
          ]} />
          {(all.length > PAGE || search) && <SearchBox value={search} onChange={value => { setSearch(value); setVisibleCount(PAGE) }} label="Filter by patient, OPD number, service or invoice number" placeholder="Filter this list" className="mx-5 mt-4" />}

          {matches.length === 0 ? (
            search ? <Empty title="No patients match" action={<button type="button" className="btn" onClick={() => setSearch('')}>Clear the filter</button>} className="py-6" />
              : <p className="px-5 py-4 text-mute">Everything from {fmtDate(date)} is on an invoice.</p>
          ) : (
            <ul className="divide-y divide-line px-5">
              {matches.slice(0, visibleCount).map(s => (
                <li key={s.patient_id} className="py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 font-semibold">{s.patient_name}</p>
                    {s.unbilled_items.length > 0 && <p className="font-semibold tabular-nums">{fmtMoney(s.total_amount)}</p>}
                  </div>
                  <p className="text-sm text-mute">{[s.opd_number, s.status].filter(Boolean).join(', ')}</p>
                  <div className="mt-1 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <p>{names(s.unbilled_items.length ? s.unbilled_items : s.items)}</p>
                      {s.existing_invoices.map(invoice => (
                        <p key={invoice.id} className="text-mute"><button type="button" onClick={() => onViewInvoice(invoice.id)} className="link">Invoice {invoice.id}</button>, {fmtMoney(invoice.amount)}, {invoice.status.toLowerCase()}</p>
                      ))}
                      {s.needs_review && <span className="flag"><span className="[&>svg]:size-3.5">{Icons.alert}</span>Check the charges</span>}
                    </div>
                    {s.unbilled_items.length > 0 && <button type="button" onClick={() => { setReview(s); setError('') }} className="btn btn-sm" aria-label={`${canBill ? 'Create the bill' : 'See the charges'} for ${s.patient_name}`}>{canBill ? <>{Icons.billing}Create bill</> : 'See charges'}</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {visibleCount < matches.length && <button type="button" className="btn btn-quiet btn-sm mx-3 mb-3" onClick={() => setVisibleCount(count => count + 10)}>Show more ({matches.length - visibleCount} left)</button>}
        </>}

      {review && (
        <Modal size="sm" title={`Bill for ${review.patient_name}`} sub={`Services on ${fmtDate(review.service_date)} that are not billed yet`} onClose={() => { if (!create.isPending) setReview(null) }} footer={<>
          <button type="button" disabled={create.isPending} onClick={() => setReview(null)} className="btn">Close</button>
          {canBill && <button type="button" disabled={create.isPending || review.needs_review} onClick={() => create.mutate(review)} className="btn btn-primary">{Icons.billing}{create.isPending ? 'Creating…' : 'Create bill'}</button>}
        </>}>
          <table className="w-full border-collapse">
            <thead className="sr-only"><tr><th>Service</th><th>Amount</th></tr></thead>
            <tbody>
              {review.unbilled_items.map((service, index) => (
                <tr key={index} className="border-b border-line">
                  <td className="py-2 pr-4">{service.service_name}</td>
                  <td className="py-2 text-right tabular-nums">{service.price_missing ? <span className="text-warn">Price missing</span> : fmtMoney(service.unit_price)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold"><th scope="row" className="py-2.5 text-left font-semibold">Total</th><td className="text-right text-lg tabular-nums">{fmtMoney(review.total_amount)}</td></tr>
            </tfoot>
          </table>
          {review.needs_review && <Notice tone="warn" className="mt-3">This bill cannot be made here. Check for missing prices, invoices without line items, or tests of a package that were billed one by one. Then create the bill by hand.</Notice>}
          {error && <Notice tone="alert" role="alert" className="mt-3">{error}</Notice>}
        </Modal>
      )}
    </Sheet>
  )
}
