import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { useInvoices, useUpdateInvoiceStatus, useDeleteInvoice, useCreateInvoice, useUpdateInvoice } from '../hooks/useBilling'
import { usePatients } from '../hooks/usePatients'
import { useClinic } from '../hooks/useSettings'
import { useMe } from '../hooks/useUsers'
import { ageSex, fmtDate, fmtDateTime, fmtMoney, patientName } from '../utils/format'
import { cn } from '../utils/cn'
import { can } from '../utils/workflow'
import { keepPreviousData } from '@tanstack/react-query'
import { Icons } from '../components/Icons'
import { InvoiceModal } from '../components/InvoiceModal'
import { PaymentModal } from '../components/PaymentModal'
import DailyBillSuggestions from '../components/DailyBillSuggestions'
import { Empty, Loading, LoadError, Modal, PageHead, SearchBox, Sheet, ShowMore, Tabs } from '../components/ui'
import type { Clinic, Invoice, Patient } from '../types'

/** Invoices drawn at a time. */
const PAGE = 50

type StatusFilter = '' | 'Pending' | 'Paid' | 'Cancelled'

const thisMonth = () => {
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  return { start: `${month}-01`, end: `${month}-${new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()}` }
}
const paidBy = (invoice: Invoice) => [invoice.payment_mode, invoice.transaction_id].filter(Boolean).join(', ')

function InvoiceStatus({ status }: { status: string }) {
  const { t } = useTranslation()
  if (status === 'Paid') return <span className="status status-ok">{Icons.check}{t('status.paid')}</span>
  if (status === 'Cancelled') return <span className="status text-mute">{Icons.minus}{t('status.cancelled')}</span>
  return <span className="status">{Icons.ring}{status === 'Pending' ? t('status.pending') : status}</span>
}

function InvoiceLines({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  return (
    <table className="w-full border-collapse tabular-nums [&_td]:border-t [&_td]:border-line [&_td]:py-2 [&_th]:py-2 [&_th]:font-medium">
      <thead>
        <tr className="text-left text-sm text-mute">
          <th>{t('billing.service')}</th>
          <th className="w-12 text-right">{t('billing.qty')}</th>
          <th className="w-24 text-right">{t('billing.unitPrice')}</th>
          <th className="w-24 text-right">{t('billing.colAmount')}</th>
        </tr>
      </thead>
      <tbody>
        {invoice.items?.length ? invoice.items.map(item => (
          <tr key={item.id}>
            <td>{item.service_name}</td>
            <td className="text-right">{item.quantity}</td>
            <td className="text-right">{fmtMoney(item.unit_price)}</td>
            <td className="text-right">{fmtMoney(item.quantity * item.unit_price)}</td>
          </tr>
        )) : <tr><td colSpan={4} className="text-mute">No line items recorded.</td></tr>}
      </tbody>
      <tfoot>
        <tr className="text-lg font-semibold">
          <td colSpan={3}>{t('common.total')}</td>
          <td className="text-right">{fmtMoney(invoice.amount)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** On paper only. index.css hides the rest of the page while this is in the document. */
function PrintedInvoice({ invoice, patient, name, clinic, onDone }: { invoice: Invoice; patient?: Patient; name: string; clinic?: Clinic; onDone: () => void }) {
  const paper = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  const [printedAt] = useState(() => new Date())
  useEffect(() => { done.current = onDone })

  useEffect(() => {
    let active = true
    const finish = () => done.current()
    window.addEventListener('afterprint', finish, { once: true })
    const images = [...(paper.current?.querySelectorAll('img') ?? [])]
    void Promise.allSettled(images.map(image => image.decode())).then(() => { if (active) window.print() })
    return () => { active = false; window.removeEventListener('afterprint', finish) }
  }, [])

  return createPortal(
    <div ref={paper} className="visit-print-document hidden bg-sheet text-ink print:block">
      <header className="flex items-start gap-5 border-b-2 border-ink pb-4">
        {clinic?.logo_path && <img src={`/api/${clinic.logo_path.replace(/\\/g, '/')}`} alt="" className="size-16 object-contain" onError={event => { event.currentTarget.style.display = 'none' }} />}
        <div className="min-w-0 flex-1">
          {clinic?.name && <h1>{clinic.name}</h1>}
          {clinic?.address && <p>{clinic.address}</p>}
          <p>{[clinic?.phone && `Phone ${clinic.phone}`, clinic?.support_email].filter(Boolean).join(', ')}</p>
        </div>
      </header>
      <div className="flex justify-between gap-8 py-5">
        <div>
          <p className="text-lg font-semibold">{name}</p>
          {patient && <p>{[ageSex(patient), patient.opd_number && `OPD number ${patient.opd_number}`].filter(Boolean).join(', ')}</p>}
          {patient?.contact_number && <p>Phone {patient.contact_number}</p>}
        </div>
        <div className="text-right">
          <h2 className="text-xl">Invoice {invoice.id}</h2>
          {invoice.created_at && <p>Date {fmtDate(invoice.created_at)}</p>}
          <p>Printed {fmtDateTime(printedAt)}</p>
        </div>
      </div>
      <InvoiceLines invoice={invoice} />
      <p className="mt-5 font-semibold">{invoice.status === 'Paid' ? `Paid by ${paidBy(invoice)}` : invoice.status === 'Cancelled' ? 'This invoice is cancelled.' : 'Not paid yet'}</p>
    </div>,
    document.body
  )
}

export default function BillingPage() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const mayBill = can(me, 'manage_billing')
  const [searchParams, setSearchParams] = useSearchParams()
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('Pending')
  const [search, setSearch] = useState('')
  const [startDate, setStartDate] = useState(() => thisMonth().start)
  const [endDate, setEndDate] = useState(() => thisMonth().end)
  /** The invoice beside the page. A new one is shown from the save answer until the list has it. */
  const [opened, setOpened] = useState<{ id: number; saved?: Invoice } | null>(null)
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null)
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Invoice | null>(null)
  const [printing, setPrinting] = useState<{ invoice: Invoice; run: number } | null>(null)

  const [shown, setShown] = useState(PAGE)

  const formattedStart = startDate ? `${startDate}T00:00:00` : undefined
  const formattedEnd = endDate ? `${endDate}T23:59:59` : undefined
  // Other dates: the invoices on the screen stay, faded, until the new ones are there.
  const { data: invoices, isLoading: invoicesLoading, isPlaceholderData: isUpdating, isError, refetch } = useInvoices(undefined, formattedStart, formattedEnd, { placeholderData: keepPreviousData })
  const { data: patients, isPending: namesLoading, isError: patientsFailed, refetch: refetchPatients } = usePatients()
  // An invoice only has the patient's number. Wait for the names instead of showing "Patient 34" first.
  const isLoading = invoicesLoading || (namesLoading && !patientsFailed)
  const clinic = useClinic()
  const updateStatus = useUpdateInvoiceStatus()
  const remove = useDeleteInvoice()
  const create = useCreateInvoice()
  const update = useUpdateInvoice()

  // The address opens the form: /billing?new=true, with patient_id, appointment_id and auto_suggest for InvoiceModal.
  const showCreate = searchParams.get('new') === 'true'
  const openCreate = () => {
    const next = new URLSearchParams(searchParams)
    next.set('new', 'true')
    setSearchParams(next, { replace: true })
  }
  const closeForm = () => {
    setEditingInvoice(null)
    if (!showCreate) return
    const next = new URLSearchParams(searchParams)
    for (const key of ['new', 'patient_id', 'appointment_id', 'auto_suggest']) next.delete(key)
    setSearchParams(next, { replace: true })
  }

  const patientMap = useMemo(() => new Map(patients?.map(patient => [patient.id, patient])), [patients])
  const nameOf = (invoice: Invoice) => {
    const patient = patientMap.get(invoice.patient_id)
    return patient ? patientName(patient) : t('billing.patientNum', { id: invoice.patient_id })
  }

  const withStatus = (status: StatusFilter) => (invoices ?? []).filter(invoice => !status || invoice.status === status)
  const sum = (status: StatusFilter) => withStatus(status).reduce((total, invoice) => total + (invoice.amount ?? 0), 0)
  const wanted = search.trim().toLowerCase()
  const displayed = withStatus(filterStatus)
    .filter(invoice => {
      const patient = patientMap.get(invoice.patient_id)
      return !wanted || [invoice.id, nameOf(invoice), patient?.opd_number, patient?.contact_number].join(' ').toLowerCase().includes(wanted)
    })
    .sort((a, b) => b.id - a.id)

  // Back to the first rows whenever other invoices are asked for.
  const [shownFor, setShownFor] = useState('')
  const asked = [startDate, endDate, wanted, filterStatus].join('|')
  if (shownFor !== asked) { setShownFor(asked); setShown(PAGE) }

  const period = startDate && endDate ? `from ${fmtDate(startDate)} to ${fmtDate(endDate)}` : startDate ? `since ${fmtDate(startDate)}` : endDate ? `up to ${fmtDate(endDate)}` : 'ever made'
  const showAllDates = () => { setStartDate(''); setEndDate('') }
  const showThisMonth = () => { const month = thisMonth(); setStartDate(month.start); setEndDate(month.end) }

  const print = (invoice: Invoice) => {
    if (clinic.isError) toast.warn('The clinic name and address could not be loaded, so they are missing on this print.')
    setPrinting(last => ({ invoice, run: (last?.run ?? 0) + 1 }))
  }
  const keepOpenCopy = (saved: Invoice) => setOpened(last => last?.id === saved.id ? { id: saved.id, saved } : last)
  const changeStatus = (invoice: Invoice, status: string) =>
    updateStatus.mutate({ id: invoice.id, data: { status } }, { onSuccess: saved => { keepOpenCopy(saved); toast.success(status === 'Cancelled' ? 'Invoice cancelled' : 'Invoice set back to pending') } })

  const live = opened ? invoices?.find(invoice => invoice.id === opened.id) ?? opened.saved : undefined
  const livePatient = live && patientMap.get(live.patient_id)

  return (
    <div className="page">
      <PageHead title={t('billing.title')}>
        {mayBill && <button type="button" onClick={openCreate} className="btn btn-primary">{Icons.billing}{t('billing.createInvoice')}</button>}
      </PageHead>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <Sheet label="Invoices">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-5 pt-4 pb-3 max-md:px-4">
            <dl className={cn('flex flex-wrap gap-x-10 gap-y-3', isUpdating && 'is-updating')} aria-busy={isUpdating}>
              {([['Pending', t('billing.outstanding'), 'billing.pendingInvoices'], ['Paid', t('billing.collectedRevenue'), 'billing.paidInvoices']] as const).map(([status, label, countKey]) => (
                <div key={status}>
                  <dt className="text-sm text-mute">{label}</dt>
                  <dd className="min-w-24 text-2xl font-semibold tabular-nums">{invoices ? fmtMoney(sum(status)) : '–'}</dd>
                  <dd className="min-h-[1lh] text-sm text-mute">{invoices ? t(countKey, { count: withStatus(status).length }) : ' '}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center gap-2 text-mute max-md:grid max-md:w-full max-md:grid-cols-2">
              <input type="date" aria-label="Invoices from" value={startDate} onChange={event => setStartDate(event.target.value)} className="input !w-auto max-md:!w-full" />
              <span className="max-md:hidden">to</span>
              <input type="date" aria-label="Invoices up to" value={endDate} onChange={event => setEndDate(event.target.value)} className="input !w-auto max-md:!w-full" />
              {startDate || endDate
                ? <button type="button" onClick={showAllDates} className="btn btn-quiet max-md:justify-self-start max-md:!px-0">All dates</button>
                : <button type="button" onClick={showThisMonth} className="btn btn-quiet max-md:justify-self-start max-md:!px-0">This month</button>}
            </div>
          </div>
          <SearchBox value={search} onChange={setSearch} label="Find an invoice by patient, OPD number, phone or invoice number" placeholder="Patient, OPD number, phone or invoice number" className="mx-5 mb-2 max-md:mx-4" />
          <Tabs label="Show" value={filterStatus} onChange={setFilterStatus} items={[
            { key: 'Pending', label: t('status.pending'), count: invoices ? withStatus('Pending').length : null },
            { key: 'Paid', label: t('status.paid'), count: invoices ? withStatus('Paid').length : null },
            { key: 'Cancelled', label: t('status.cancelled'), count: invoices ? withStatus('Cancelled').length : null },
            { key: '', label: t('billing.filterAll'), count: invoices ? invoices.length : null },
          ]} />
          {patientsFailed && <LoadError what="patient names" onRetry={() => void refetchPatients()} className="mt-4 mb-1" />}

          {isError && invoices && <LoadError what="the newest invoices" onRetry={() => void refetch()} className="mt-4 mb-1" />}
          {isLoading ? <Loading shape="table" rows={7} label="Loading invoices…" />
            : !invoices ? <LoadError what="invoices" onRetry={() => void refetch()} className="mt-5" />
            : invoices.length === 0 ? <Empty title={t('billing.noInvoices')} sub={startDate || endDate ? `There is no invoice ${period}.` : t('billing.noInvoicesSub')} action={(startDate || endDate) && <button type="button" onClick={showAllDates} className="btn">Show all dates</button>} />
            : displayed.length === 0 ? (
              !wanted && filterStatus === 'Pending'
                ? <Empty title="Nothing left to collect" sub={`Every invoice ${period} is paid or cancelled.`} action={(startDate || endDate) && <button type="button" onClick={showAllDates} className="btn">Check all dates</button>} />
                : <Empty title="No invoices match" action={wanted && filterStatus
                  ? <button type="button" onClick={() => setFilterStatus('')} className="btn">Look in all invoices</button>
                  : <button type="button" onClick={() => { setSearch(''); setFilterStatus('') }} className="btn">Show all invoices</button>} />
            ) : (
              <table className={cn('data-table is-cards', isUpdating && 'is-updating')} aria-busy={isUpdating}>
                <thead>
                  <tr><th>{t('billing.colInvoice')}</th><th>{t('billing.colPatient')}</th><th>{t('billing.colItems')}</th><th>{t('settings.colStatus')}</th><th className="num">{t('billing.colAmount')}</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {displayed.slice(0, shown).map(invoice => {
                    const name = nameOf(invoice)
                    const patient = patientMap.get(invoice.patient_id)
                    return (
                      <tr key={invoice.id} className={cn(opened?.id === invoice.id && 'is-on', invoice.status === 'Cancelled' && 'text-mute')}>
                        <td data-label="Invoice" className="tabular-nums max-md:row-start-2">{invoice.id}</td>
                        <td>
                          <button type="button" onClick={() => setOpened({ id: invoice.id })} className="link link-ink" aria-label={`Open invoice ${invoice.id} of ${name}`}>{name}</button>
                          {patient?.opd_number && <span className="block text-sm text-mute">{patient.opd_number}</span>}
                        </td>
                        <td className="card-hide">
                          <span className="block max-w-32 truncate lg:max-xl:max-w-64 2xl:max-w-72" title={invoice.items?.map(item => item.service_name).join(', ')}>{invoice.items?.[0]?.service_name ?? <span className="text-mute">No line items</span>}</span>
                          {(invoice.items?.length ?? 0) > 1 && <span className="block text-sm text-mute">{t('billing.itemCount', { count: invoice.items?.length })}</span>}
                        </td>
                        <td>
                          <InvoiceStatus status={invoice.status} />
                          {invoice.status === 'Paid' && <span className="block text-sm text-mute">{invoice.payment_mode}</span>}
                        </td>
                        <td className="num card-hide font-semibold">{fmtMoney(invoice.amount)}</td>
                        <td className="card-side">
                          <span className="mb-1 block font-semibold tabular-nums md:hidden">{fmtMoney(invoice.amount)}</span>
                          <span className="flex justify-end">
                            {invoice.status === 'Pending'
                              ? mayBill && <button type="button" onClick={() => { updateStatus.reset(); setPayingInvoice(invoice) }} className="btn btn-sm" aria-label={`Collect payment from ${name}, invoice ${invoice.id}`}>{Icons.rupee}Collect</button>
                              : <button type="button" onClick={() => print(invoice)} className="btn btn-quiet btn-icon btn-sm" aria-label={`Print invoice ${invoice.id} of ${name}`} data-tip="Print">{Icons.print}</button>}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          {!isLoading && <ShowMore shown={shown} total={displayed.length} step={PAGE} onMore={() => setShown(shown + PAGE)} />}
        </Sheet>

        <aside className="max-xl:order-first">
          <DailyBillSuggestions
            onCreated={invoice => setOpened({ id: invoice.id, saved: invoice })}
            onViewInvoice={id => {
              setOpened({ id })
              // An older bill can be outside the dates on the page.
              if (!invoices?.some(invoice => invoice.id === id)) showAllDates()
            }} />
        </aside>
      </div>

      {opened && (
        <Modal placement="side" size="md" title={`Invoice ${opened.id}`} onClose={() => setOpened(null)}
          sub={live && [nameOf(live), ageSex(livePatient), livePatient?.opd_number].filter(Boolean).join(', ')}
          footer={live && <>
            <button type="button" onClick={() => print(live)} className="btn">{Icons.print}Print</button>
            {mayBill && live.status === 'Pending' && <button type="button" onClick={() => setEditingInvoice(live)} className="btn">{Icons.edit}{t('common.edit')}</button>}
            {mayBill && live.status === 'Pending' && <button type="button" onClick={() => { updateStatus.reset(); setPayingInvoice(live) }} className="btn btn-primary">{Icons.rupee}Collect payment</button>}
          </>}>
          {live ? <>
            <p className="mb-3 flex flex-wrap items-center gap-x-3">
              <InvoiceStatus status={live.status} />
              {live.status === 'Paid' && <span className="text-mute">{paidBy(live)}</span>}
              {live.created_at && <span className="text-mute">Made on {fmtDate(live.created_at)}</span>}
            </p>
            <InvoiceLines invoice={live} />
            {clinic.isError && <LoadError what="the clinic name and address for printing" onRetry={() => void clinic.refetch()} className="mx-0 mt-4 mb-0" />}
            <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">
              {mayBill && live.status !== 'Pending' && <button type="button" onClick={() => changeStatus(live, 'Pending')} disabled={updateStatus.isPending} className="btn btn-sm">{Icons.undo}Set back to pending</button>}
              {mayBill && live.status !== 'Cancelled' && <button type="button" onClick={() => changeStatus(live, 'Cancelled')} disabled={updateStatus.isPending} className="btn btn-sm">{Icons.ban}Cancel this invoice</button>}
              {can(me, 'delete_billing') && <button type="button" onClick={() => setConfirmDelete(live)} className="btn btn-danger btn-sm">{Icons.trash}{t('billing.deleteInvoice')}</button>}
            </div>
          </> : isLoading ? <Loading rows={4} label="Loading the invoice…" className="px-0" />
            : isError ? <LoadError what="this invoice" onRetry={() => void refetch()} className="mx-0" />
            : <p className="text-mute">This invoice was not found. It may have been deleted.</p>}
        </Modal>
      )}

      {(showCreate || editingInvoice) && (
        <InvoiceModal
          key={editingInvoice?.id ?? 'new'}
          patients={patients}
          invoice={editingInvoice || undefined}
          onRetryPatients={patientsFailed ? () => void refetchPatients() : undefined}
          onClose={closeForm}
          onSave={async data => {
            if (editingInvoice) {
              keepOpenCopy(await update.mutateAsync({ id: editingInvoice.id, data }))
              toast.success('Invoice saved')
            } else {
              const saved = await create.mutateAsync(data)
              toast.success('Bill created')
              setOpened({ id: saved.id, saved })
            }
            closeForm()
          }}
        />
      )}

      {payingInvoice && (
        <PaymentModal
          invoiceId={payingInvoice.id}
          amount={payingInvoice.amount}
          patientName={nameOf(payingInvoice)}
          onClose={() => setPayingInvoice(null)}
          onSave={data => {
            updateStatus.mutate({ id: payingInvoice.id, data }, {
              onSuccess: paid => { setPayingInvoice(null); keepOpenCopy(paid); toast.success(<span>Payment saved. <button type="button" className="link" onClick={() => print(paid)}>Print receipt</button></span>) },
            })
          }}
          isSaving={updateStatus.isPending}
          error={updateStatus.error}
        />
      )}

      {confirmDelete && (
        <Modal size="sm" title={t('billing.deleteTitle')} onClose={() => setConfirmDelete(null)} footer={<>
          <button type="button" onClick={() => setConfirmDelete(null)} className="btn">{t('common.cancel')}</button>
          <button type="button" onClick={() => { remove.mutate(confirmDelete.id, { onSuccess: () => { toast.success('Invoice deleted') } }); setConfirmDelete(null); setOpened(null) }} className="btn btn-danger">{Icons.trash}{t('common.delete')}</button>
        </>}>
          <p>{t('billing.deleteConfirmPre')} <strong className="font-semibold">#{confirmDelete.id}</strong> {t('billing.deleteConfirmPost')}</p>
        </Modal>
      )}

      {printing && !clinic.isPending && <PrintedInvoice key={printing.run} invoice={printing.invoice} patient={patientMap.get(printing.invoice.patient_id)} name={nameOf(printing.invoice)} clinic={clinic.data} onDone={() => setPrinting(null)} />}
    </div>
  )
}
