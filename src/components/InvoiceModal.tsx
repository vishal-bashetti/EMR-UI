import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAppointments } from '../hooks/useAppointments'
import { suggestBill } from '../api/billing'
import { ageSex, fmtDateTime, fmtMoney, patientName } from '../utils/format'
import { localDate } from '../utils/workflow'
import { Combo } from './Combo'
import { Icons } from './Icons'
import { ItemAutocomplete } from './ItemAutocomplete'
import { LoadError, Modal, Notice } from './ui'
import type { Appointment, Invoice, InvoiceInput, Patient } from '../types'

interface ItemRow {
  service_name: string
  quantity: number | string
  unit_price: number | string
}

interface InvoiceFormState {
  patient_id: string
  /** null: nothing chosen yet, so the patient's latest visit is used. '': on purpose none. */
  appointment_id: string | null
  items: ItemRow[]
}

const emptyItem = (): ItemRow => ({ service_name: '', quantity: 1, unit_price: '' })
const lineTotal = (item: ItemRow) => Number(item.quantity) * Number(item.unit_price) || 0

/** The newest visit up to today. Only when there is none, one that is still to come. */
const latestVisit = (appointments: Appointment[] = []) => {
  const newestFirst = [...appointments].sort((a, b) => new Date(b.appointment_time).getTime() - new Date(a.appointment_time).getTime())
  return newestFirst.find(appointment => appointment.appointment_time.slice(0, 10) <= localDate()) ?? newestFirst[0]
}

export function InvoiceModal({ patients, invoice, defaultPatientId, defaultAppointmentId, onRetryPatients, onClose, onSave }: {
  patients?: Patient[]
  invoice?: Invoice
  defaultPatientId?: number
  defaultAppointmentId?: number
  /** Pass this only when the patient list failed to load. */
  onRetryPatients?: () => void
  onClose: () => void
  onSave: (data: InvoiceInput) => Promise<void> | void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const patientBox = useRef<HTMLDivElement>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const [form, setForm] = useState<InvoiceFormState>(
    invoice ? {
      patient_id: String(invoice.patient_id),
      appointment_id: invoice.appointment_id ? String(invoice.appointment_id) : '',
      items: invoice.items?.length
        ? invoice.items.map(item => ({ service_name: item.service_name, quantity: item.quantity, unit_price: item.unit_price }))
        : [emptyItem()],
    } : {
      patient_id: defaultPatientId ? String(defaultPatientId) : searchParams.get('patient_id') || '',
      appointment_id: defaultAppointmentId ? String(defaultAppointmentId) : searchParams.get('appointment_id') || null,
      items: [emptyItem()],
    }
  )
  const [patientSearch, setPatientSearch] = useState('')
  const [justAdded, setJustAdded] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestNote, setSuggestNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<'patient' | 'items' | 'unnamed' | 'save' | null>(null)

  const validItems = form.items.filter(item => String(item.service_name).trim() !== '')
  const totalAmount = validItems.reduce((sum, item) => sum + lineTotal(item), 0)

  const addItem = () => { setJustAdded(true); setForm(f => ({ ...f, items: [...f.items, emptyItem()] })) }
  const removeItem = (index: number) => setForm(f => ({ ...f, items: f.items.filter((_, i) => i !== index) }))
  const updateItem = (index: number, field: keyof ItemRow, value: string) =>
    setForm(f => ({ ...f, items: f.items.map((item, i) => i === index ? { ...item, [field]: value } : item) }))

  const patientIdNum = form.patient_id ? Number(form.patient_id) : undefined
  const appointments = useAppointments(patientIdNum ? { patient_id: patientIdNum } : undefined)
  const visits = patientIdNum ? appointments.data : undefined
  const picksLatest = !invoice && !defaultAppointmentId && !searchParams.get('appointment_id')
  const appointmentId = form.appointment_id ?? (picksLatest ? String(latestVisit(visits)?.id ?? '') : '')

  const patient = patients?.find(item => item.id === patientIdNum)
  const wanted = patientSearch.trim().toLowerCase()
  const matches = (patients ?? [])
    .filter(item => !wanted || `${patientName(item)} ${item.opd_number ?? ''} ${item.contact_number}`.toLowerCase().includes(wanted))
    .slice(0, 8)
  const choosePatient = (id: string) => { setForm(f => ({ ...f, patient_id: id, appointment_id: null })); setPatientSearch(''); setSuggestNote(''); setProblem(null) }

  // Start at the patient, and stay there when one is picked or changed.
  useEffect(() => { patientBox.current?.querySelector<HTMLElement>('input, button')?.focus() }, [form.patient_id])

  const loadSuggestion = async () => {
    const id = Number(appointmentId)
    if (!id) { setSuggestNote(t('billing.suggestErrorNoId')); return }
    setSuggesting(true)
    setSuggestNote('')
    try {
      const suggestion = await suggestBill(id)
      setJustAdded(false)
      setForm(f => ({
        patient_id: String(suggestion.patient_id),
        appointment_id: String(id),
        items: suggestion.items.length ? suggestion.items : f.items,
      }))
      if (!suggestion.items.length) setSuggestNote('This appointment has no charges to add.')
    } catch {
      setSuggestNote(t('billing.suggestErrorFail'))
    } finally {
      setSuggesting(false)
    }
  }

  // /billing?new=true&appointment_id=12&auto_suggest=true fills the lines once.
  const wantsSuggestion = searchParams.get('auto_suggest') === 'true' && !!appointmentId && !invoice
  const suggestOnce = useEffectEvent(() => {
    if (suggesting || form.items.length !== 1 || form.items[0].service_name !== '') return
    void loadSuggestion()
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('auto_suggest')
    setSearchParams(nextParams, { replace: true })
  })
  useEffect(() => { if (wantsSuggestion) suggestOnce() }, [wantsSuggestion])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.patient_id) { setProblem('patient'); patientBox.current?.querySelector('input')?.focus(); return }
    if (form.items.some(item => !String(item.service_name).trim() && Number(item.unit_price))) { setProblem('unnamed'); return }
    if (!validItems.length) { setProblem('items'); return }
    setProblem(null)
    setSaving(true)
    try {
      await onSave({
        patient_id: Number(form.patient_id),
        appointment_id: appointmentId ? Number(appointmentId) : undefined,
        amount: totalAmount,
        status: invoice ? invoice.status : 'Pending',
        items: validItems.map(item => ({ service_name: item.service_name, quantity: Number(item.quantity), unit_price: Number(item.unit_price) })),
      })
    } catch {
      setProblem('save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal size="lg" keepOpen onClose={onClose}
      title={invoice ? `Edit invoice ${invoice.id}` : t('billing.modalTitle')}
      footer={<>
        <p className="mr-auto flex items-baseline gap-3 max-md:w-full max-md:justify-between" aria-live="polite">
          <span className="text-mute">{t('common.total')}</span>
          <span className="text-xl font-semibold tabular-nums">{fmtMoney(totalAmount)}</span>
        </p>
        <button type="button" onClick={onClose} className="btn">{t('common.cancel')}</button>
        <button type="submit" form={formId} disabled={saving} className="btn btn-primary">{saving ? t('common.saving') : invoice ? 'Save invoice' : t('billing.createInvoice')}</button>
      </>}>
      <form id={formId} onSubmit={handleSubmit} className="min-h-[27rem] space-y-5">
        <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
          <div ref={patientBox} className="min-w-0">
            <p className="field-label">{t('billing.patient')}{invoice ? '' : ' *'}</p>
            {form.patient_id ? (
              <div className="flex min-h-[38px] items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{patient ? patientName(patient) : t('billing.patientNum', { id: form.patient_id })}</p>
                  {patient && <p className="text-sm text-mute">{[ageSex(patient), patient.opd_number, patient.contact_number].filter(Boolean).join(', ')}</p>}
                </div>
                {!invoice && <button type="button" onClick={() => choosePatient('')} className="btn btn-quiet btn-sm">Change</button>}
              </div>
            ) : (
              <Combo value={patientSearch} onChange={setPatientSearch} label={t('billing.patient')} placeholder="Name, OPD number or phone"
                options={matches.map(item => ({ key: String(item.id), label: patientName(item), sub: [ageSex(item), item.opd_number, item.contact_number].filter(Boolean).join(', ') }))}
                onPick={option => choosePatient(option.key)}
                onEnter={() => { if (wanted && matches.length === 1) choosePatient(String(matches[0].id)) }}
                message={!patients ? (onRetryPatients ? undefined : 'Loading patients…') : matches.length ? undefined : 'No patient matches.'} />
            )}
            {problem === 'patient' && <p role="alert" className="field-error">Choose the patient this invoice is for.</p>}
            {onRetryPatients && <LoadError what="the patient list" onRetry={onRetryPatients} className="mx-0 mt-2 mb-0" />}
          </div>

          <div className="min-w-0">
            <label htmlFor={`${formId}-visit`} className="field-label">Appointment {t('common.optional')}</label>
            <div className="flex gap-2">
              <select id={`${formId}-visit`} className="input min-w-0 flex-1" value={appointmentId} disabled={!!patientIdNum && appointments.isLoading}
                onChange={event => { setSuggestNote(''); setForm(f => ({ ...f, appointment_id: event.target.value })) }}>
                {!invoice?.appointment_id && <option value="">{patientIdNum && appointments.isLoading ? t('common.loading') : 'None'}</option>}
                {appointmentId && !visits?.some(visit => String(visit.id) === appointmentId) && <option value={appointmentId}>Appointment {appointmentId}</option>}
                {visits?.map(visit => <option key={visit.id} value={visit.id}>{[fmtDateTime(visit.appointment_time), visit.appointment_type?.name, visit.status].filter(Boolean).join(', ')}</option>)}
              </select>
              <button type="button" onClick={() => void loadSuggestion()} disabled={suggesting || !appointmentId} title={t('billing.suggestTitle')} className="btn">
                {suggesting ? t('common.loading') : t('billing.suggestItems')}
              </button>
            </div>
            {suggestNote && <p role="alert" className="field-error">{suggestNote}</p>}
            {!!patientIdNum && appointments.isError && <LoadError what="this patient's appointments" onRetry={() => void appointments.refetch()} className="mx-0 mt-2 mb-0" />}
          </div>
        </div>

        <div>
          <h3 className="mb-2">{t('billing.lineItems')}</h3>
          <table className="w-full border-collapse max-md:block">
            <thead className="max-md:sr-only">
              <tr className="text-left text-sm text-mute [&>th]:pb-1.5 [&>th]:font-medium">
                <th>{t('billing.service')}</th>
                <th className="w-20">{t('billing.qty')}</th>
                <th className="w-28 text-right">{t('billing.unitPrice')}</th>
                <th className="w-28 text-right">{t('billing.colAmount')}</th>
                <th className="w-10"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {form.items.map((item, index) => {
                const line = `line ${index + 1}`
                return (
                  <tr key={index} className="max-md:grid max-md:grid-cols-[4.5rem_minmax(0,1fr)_minmax(4.5rem,auto)_auto] max-md:items-center max-md:gap-2 max-md:border-t max-md:border-line max-md:py-3">
                    <td className="py-1 max-md:col-span-full md:pr-2">
                      <ItemAutocomplete
                        value={item.service_name}
                        onChange={value => updateItem(index, 'service_name', value)}
                        onSelect={(name, price) => { updateItem(index, 'service_name', name); updateItem(index, 'unit_price', String(price)) }}
                        label={`${t('billing.service')}, ${line}`}
                        placeholder={t('billing.serviceNamePlaceholder')}
                        autoFocus={justAdded && index === form.items.length - 1}
                      />
                    </td>
                    <td className="py-1 md:pr-2">
                      <input className="input text-right tabular-nums" type="number" min="1" required aria-label={`${t('billing.qty')}, ${line}`} value={item.quantity} onChange={event => updateItem(index, 'quantity', event.target.value)} />
                    </td>
                    <td className="py-1">
                      <input className="input text-right tabular-nums" type="number" step="0.01" aria-label={`${t('billing.unitPrice')}, ${line}`} placeholder="0" value={item.unit_price} onChange={event => updateItem(index, 'unit_price', event.target.value)} />
                    </td>
                    <td className="py-1 text-right tabular-nums">{fmtMoney(lineTotal(item))}</td>
                    <td className="py-1 text-right">
                      {form.items.length > 1 && <button type="button" onClick={() => removeItem(index)} className="x-btn" aria-label={`Remove ${item.service_name || line}`}>{Icons.x}</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <button type="button" onClick={addItem} className="btn btn-quiet btn-sm mt-1.5 -ml-2">{Icons.plus}{t('billing.addItem')}</button>
        </div>

        {problem === 'items' && <Notice tone="alert" role="alert">Add at least one service before saving.</Notice>}
        {problem === 'unnamed' && <Notice tone="alert" role="alert">A line has a price but no service. Name the service or remove the line.</Notice>}
        {problem === 'save' && <Notice tone="alert" role="alert">The invoice was not saved. Check the details and try again.</Notice>}
      </form>
    </Modal>
  )
}
