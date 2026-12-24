import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { keepPreviousData } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { toast } from 'react-toastify'
import { usePatients, useCreatePatient, useDeletePatient } from '../hooks/usePatients'
import { useMe } from '../hooks/useUsers'
import { can } from '../utils/workflow'
import { ageSex, fmtDate, patientName, plural } from '../utils/format'
import { cn } from '../utils/cn'
import { PatientQuickPreviewDrawer } from '../components/PatientQuickPreviewDrawer'
import { Empty, Field, Loading, LoadError, Modal, Notice, PageHead, SearchBox, Sheet } from '../components/ui'
import type { Patient } from '../types'

interface PatientFormState {
  first_name: string
  last_name: string
  dob: string
  gender: string
  contact_number: string
  email: string
  blood_group: string
  address: string
  language: string
  opd_number: string
  emergency_contact: string
  emergency_phone: string
}

const EMPTY_FORM: PatientFormState = {
  first_name: '', last_name: '', dob: '', gender: '',
  contact_number: '', email: '', blood_group: '', address: '', language: '',
  opd_number: '', emergency_contact: '', emergency_phone: ''
}
const PAGE = 20

/** Ready to type on a computer. On a phone the keyboard would cover the list. */
function PatientSearch({ value, onChange, onEnter, placeholder }: { value: string; onChange: (value: string) => void; onEnter: () => void; placeholder: string }) {
  const box = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches) box.current?.querySelector('input')?.focus()
  }, [])
  return (
    <form ref={box} role="search" onSubmit={event => { event.preventDefault(); onEnter() }}>
      <SearchBox value={value} onChange={onChange} label="Search patients by name, OPD number, phone or email" placeholder={placeholder} className="[&_input]:min-h-12 [&_input]:text-lg" />
    </form>
  )
}

function NewPatientModal({ onClose, onSaved }: { onClose: () => void; onSaved: (patient: Patient) => void }) {
  const { t } = useTranslation()
  const [form, setForm] = useState<PatientFormState>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const create = useCreatePatient()

  const set = (key: keyof PatientFormState) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [key]: event.target.value }))

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (form.dob && new Date(form.dob) > new Date()) {
      setFormError('Date of birth cannot be in the future.')
      return
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setFormError('The email address is not complete. Check it, or leave it empty.')
      return
    }
    setFormError('')
    try {
      onSaved(await create.mutateAsync(form))
    } catch (err) {
      const detail = isAxiosError(err) ? (err.response?.data as { detail?: string } | undefined)?.detail : undefined
      setFormError(typeof detail === 'string' ? detail : t('patients.failedCreate'))
    }
  }

  const grid = 'mt-2.5 grid gap-x-4 gap-y-3.5 md:grid-cols-2'
  return (
    <Modal size="lg" keepOpen title={t('patients.modalTitle')} sub="Fields marked * are needed" closeLabel="Close new patient form" onClose={onClose} footer={<>
      {formError && <p role="alert" className="mr-auto min-w-0 flex-1 text-alert max-md:w-full max-md:flex-none">{formError}</p>}
      <button type="button" onClick={onClose} className="btn">{t('common.cancel')}</button>
      <button type="submit" form="new-patient" disabled={create.isPending} className="btn btn-primary">{create.isPending ? t('common.saving') : t('patients.savePatient')}</button>
    </>}>
      <form id="new-patient" onSubmit={handleSubmit} className="grid gap-6">
        <section>
          <h3>Who they are</h3>
          <div className={grid}>
            <Field label={t('patients.firstName')} required><input className="input" value={form.first_name} onChange={set('first_name')} data-autofocus autoComplete="off" /></Field>
            <Field label={t('patients.lastName')} required><input className="input" value={form.last_name} onChange={set('last_name')} autoComplete="off" /></Field>
            <Field label={t('patients.dob')} required><input className="input" type="date" value={form.dob} onChange={set('dob')} max={new Date().toISOString().split('T')[0]} /></Field>
            <Field label={t('patients.colGender')} required>
              <select className="input" value={form.gender} onChange={set('gender')}>
                <option value="" disabled>{t('common.select')}</option>
                <option value="Male">{t('gender.male')}</option>
                <option value="Female">{t('gender.female')}</option>
                <option value="Other">{t('gender.other')}</option>
              </select>
            </Field>
            <Field label="OPD number" required><input className="input" value={form.opd_number} onChange={set('opd_number')} autoComplete="off" /></Field>
            <Field label={t('patients.bloodGroup')} required>
              <select className="input" value={form.blood_group} onChange={set('blood_group')}>
                <option value="" disabled>{t('common.select')}</option>
                {['A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'].map(group => <option key={group}>{group}</option>)}
              </select>
            </Field>
            <Field label="Language"><input className="input" value={form.language} onChange={set('language')} placeholder="For example Kannada" /></Field>
          </div>
        </section>
        <section className="border-t border-line pt-5">
          <h3>How to reach them</h3>
          <div className={grid}>
            <Field label={t('patients.contactNumber')} required><input className="input" inputMode="tel" value={form.contact_number} onChange={set('contact_number')} autoComplete="off" /></Field>
            <Field label={t('patients.email')}><input className="input" type="email" value={form.email} onChange={set('email')} autoComplete="off" /></Field>
            <Field label="Address" className="md:col-span-2"><input className="input" value={form.address} onChange={set('address')} autoComplete="off" /></Field>
          </div>
        </section>
        <section className="border-t border-line pt-5">
          <h3>Who to call in an emergency</h3>
          <div className={grid}>
            <Field label="Emergency contact name"><input className="input" value={form.emergency_contact} onChange={set('emergency_contact')} autoComplete="off" /></Field>
            <Field label="Emergency contact phone"><input className="input" inputMode="tel" value={form.emergency_phone} onChange={set('emergency_phone')} autoComplete="off" /></Field>
          </div>
        </section>
      </form>
    </Modal>
  )
}

export default function PatientsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: me, isPending: permissionsPending } = useMe()
  const canViewPatients = can(me, 'view_patients')
  const canManagePatients = can(me, 'manage_patients')
  const canCreatePatients = canViewPatients && canManagePatients
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('search') || ''
  // The address opens the form: /patients?action=new. Closing takes it out again, so the same link works twice.
  const showForm = searchParams.get('action') === 'new'
  const [debouncedSearch, setDebouncedSearch] = useState(search)
  const [visibleCount, setVisibleCount] = useState(PAGE)
  const [previewPatient, setPreviewPatient] = useState<Patient | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Patient | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  const { data: patients, isLoading, isError, isPlaceholderData, refetch } = usePatients(debouncedSearch || undefined, { enabled: canViewPatients, placeholderData: keepPreviousData })
  const remove = useDeletePatient()

  const setSearch = (value: string) => { setSearchParams(value ? { search: value } : {}, { replace: true }); setVisibleCount(PAGE) }
  const setForm = (open: boolean) => {
    const next = new URLSearchParams(searchParams)
    if (open) next.set('action', 'new')
    else next.delete('action')
    setSearchParams(next, { replace: true })
  }

  if (permissionsPending) return <div className="page"><Loading rows={6} label="Loading your permissions…" /></div>
  if (!canViewPatients) return <div className="page"><Notice tone="warn" role="alert">You do not have permission to view patients.</Notice></div>

  const looking = isLoading || isPlaceholderData || search !== debouncedSearch
  // Results of a search by name, everyone else with the newest registration first.
  const rows = debouncedSearch
    ? [...(patients ?? [])].sort((a, b) => patientName(a).localeCompare(patientName(b)))
    : [...(patients ?? [])].sort((a, b) => b.id - a.id)
  const only = debouncedSearch && !looking && rows.length === 1 ? rows[0] : null

  return (
    <div className="page">
      <PageHead title={t('patients.title')}>
        {canCreatePatients && <button type="button" onClick={() => setForm(true)} className="btn btn-primary">{t('patients.newPatient')}</button>}
      </PageHead>

      <Sheet label="Patients">
        <div className="p-5 pb-2 max-md:p-4 max-md:pb-2">
          <PatientSearch value={search} onChange={setSearch} onEnter={() => { if (only) navigate(`/patients/${only.id}`) }} placeholder={t('patients.searchPlaceholder')} />
          <p aria-live="polite" className="mt-3 text-mute">
            {looking ? 'Looking…' : isError ? '' : only ? '1 patient found. Press Enter to open the chart.' : debouncedSearch ? `${plural(rows.length, 'patient')} found` : `${plural(rows.length, 'patient')}, newest first`}
          </p>
        </div>

        {isLoading ? <Loading rows={8} label="Loading patients…" />
          : isError ? <LoadError what="patients" onRetry={() => void refetch()} />
          : rows.length === 0 ? (
            <Empty title={t('patients.noneFound')}
              sub={debouncedSearch.trim().includes(' ') ? 'The search looks at one name at a time. Try only the first name, only the last name, or the phone number.' : t('patients.noneFoundSub')}
              action={debouncedSearch && <button type="button" onClick={() => setSearch('')} className="btn">Clear the search</button>} />
          ) : (
            <table className={cn('data-table is-cards', looking && 'opacity-60')} aria-busy={looking}>
              <thead>
                <tr><th>{t('patients.colPatient')}</th><th>Age and sex</th><th>OPD number</th><th>{t('patients.colContact')}</th><th>{t('patients.colBloodGroup')}</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {rows.slice(0, visibleCount).map(patient => {
                  const name = patientName(patient)
                  return (
                    <tr key={patient.id} className={cn(previewPatient?.id === patient.id && 'is-on')}>
                      <td><Link to={`/patients/${patient.id}`} className="link link-ink text-md" title={t('patients.viewPatient')}>{name}</Link></td>
                      <td>{ageSex(patient)} <span className="text-sm text-mute md:block">{fmtDate(patient.dob, 'Date of birth not recorded')}</span></td>
                      <td data-label="OPD" className="tabular-nums">{patient.opd_number || <span className="text-mute">None, patient ID {patient.id}</span>}</td>
                      <td data-label="Phone" className="tabular-nums">{patient.contact_number || <span className="text-mute">Not recorded</span>}</td>
                      <td className="card-hide">{patient.blood_group || <span className="text-mute">Not recorded</span>}</td>
                      <td className="card-side"><span className="flex justify-end"><button type="button" onClick={() => setPreviewPatient(patient)} className="btn btn-sm" aria-label={`Preview ${name}`}>Preview</button></span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        {!isError && visibleCount < rows.length && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
            <button type="button" className="btn" onClick={() => setVisibleCount(count => count + PAGE)}>Show {PAGE} more</button>
            <span className="text-mute">{visibleCount} of {rows.length} shown</span>
          </div>
        )}
      </Sheet>

      {showForm && canCreatePatients && (
        <NewPatientModal onClose={() => setForm(false)} onSaved={saved => { toast.success('Patient saved'); setForm(false); setPreviewPatient(saved) }} />
      )}

      <PatientQuickPreviewDrawer patient={previewPatient} onClose={() => setPreviewPatient(null)}
        onDelete={canManagePatients ? setConfirmDelete : undefined} deleteLabel={t('patients.deletePatient')} />

      {confirmDelete && (
        <Modal size="sm" title={t('patients.deleteTitle')} onClose={() => setConfirmDelete(null)} footer={<>
          <button type="button" onClick={() => setConfirmDelete(null)} className="btn">{t('common.cancel')}</button>
          <button type="button" onClick={() => { remove.mutate(confirmDelete.id, { onSuccess: () => { toast.success('Patient deleted') } }); setConfirmDelete(null); setPreviewPatient(null) }} className="btn btn-danger">{t('common.delete')}</button>
        </>}>
          <p>{t('patients.deleteConfirm', { name: patientName(confirmDelete) })}</p>
        </Modal>
      )}
    </div>
  )
}
