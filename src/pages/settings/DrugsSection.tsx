import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { useAllDrugs, useCreateDrug, useUpdateDrug } from '../../hooks/useDrugs'
import { Icons } from '../../components/Icons'
import { Empty, Field, Notice, SearchBox, Sheet } from '../../components/ui'
import { ConfirmModal, FormModal, NotLoaded } from './parts'
import { counted } from './helpers'
import type { Drug, DrugInput } from '../../types'

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Drops', 'Cream', 'Ointment', 'Inhaler', 'Patch']
/** The list request asks for this many and says nothing about the rest. */
const LIST_LIMIT = 200

const toInput = (drug?: Drug): DrugInput => ({
  name: drug?.name ?? '',
  generic_name: drug?.generic_name ?? '',
  form: drug?.form ?? '',
  strength: drug?.strength ?? '',
  manufacturer: drug?.manufacturer ?? '',
  is_active: drug?.is_active ?? true,
})

function DrugModal({ drug, onClose }: { drug?: Drug; onClose: () => void }) {
  const { t } = useTranslation()
  const createDrug = useCreateDrug()
  const updateDrug = useUpdateDrug()
  const [form, setForm] = useState(() => toInput(drug))
  const set = (key: Exclude<keyof DrugInput, 'is_active'>) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }))
  return (
    <FormModal title={drug ? `Edit ${drug.name}` : t('settings.addDrug')} onClose={onClose}
      onSave={() => drug ? updateDrug.mutateAsync({ id: drug.id, data: form }) : createDrug.mutateAsync(form)}
      save={drug ? 'Save drug' : t('settings.addDrug')} done={drug ? 'Drug saved' : 'Drug added'} failed="Could not save the drug.">
      <Field label={t('settings.drugName')} required><input data-autofocus className="input" value={form.name} onChange={set('name')} placeholder="e.g. Crocin" /></Field>
      <Field label={t('settings.genericName')}><input className="input" value={form.generic_name} onChange={set('generic_name')} placeholder="e.g. Paracetamol" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('settings.form')}>
          <select className="input" value={form.form} onChange={set('form')}>
            <option value="">{t('settings.selectForm')}</option>
            {(form.form && !FORMS.includes(form.form) ? [form.form, ...FORMS] : FORMS).map(item => <option key={item}>{item}</option>)}
          </select>
        </Field>
        <Field label={t('settings.strength')}><input className="input" value={form.strength} onChange={set('strength')} placeholder="e.g. 500 mg" /></Field>
      </div>
      <Field label={t('settings.manufacturer')}><input className="input" value={form.manufacturer} onChange={set('manufacturer')} /></Field>
    </FormModal>
  )
}

export default function DrugsSection({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const drugs = useAllDrugs()
  const updateDrug = useUpdateDrug()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Drug | 'new' | null>(null)
  const [deactivating, setDeactivating] = useState<Drug | null>(null)
  const wanted = search.trim().toLowerCase()
  const rows = (drugs.data ?? []).filter(drug => !wanted || [drug.name, drug.generic_name, drug.form, drug.strength, drug.manufacturer].filter(Boolean).join(' ').toLowerCase().includes(wanted))
  const setActive = (drug: Drug, is_active: boolean) => updateDrug.mutateAsync({ id: drug.id, data: { ...toInput(drug), is_active } })

  return (
    <Sheet title={counted(t('settings.drugCatalogCount', { count: drugs.data?.length ?? 0 }), !!drugs.data)} sub="What doctors can pick when they write a prescription."
      actions={<>
        {(drugs.isPending || !!drugs.data?.length) && <SearchBox value={search} onChange={setSearch} label="Filter the drugs" placeholder="Filter this list" className="w-48 max-md:flex-1" />}
        {canEdit && <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>{Icons.plus}{t('settings.addDrug')}</button>}
      </>}>
      {drugs.data && drugs.data.length >= LIST_LIMIT && <div className="px-5 pb-3"><Notice>Only {LIST_LIMIT} drugs are listed and filtered here. Doctors can still find the others when they prescribe.</Notice></div>}
      {!drugs.data ? <NotLoaded query={drugs} what="the drugs" rows={8} />
        : drugs.data.length === 0 ? <Empty title={t('settings.noDrugs')} sub="Drugs you add here can be picked in prescriptions." />
        : rows.length === 0 ? <Empty title="No drugs match" action={<button type="button" className="btn" onClick={() => setSearch('')}>Show all drugs</button>} />
        : (
          <table className="data-table is-cards">
            <thead><tr><th>{t('settings.colName')}</th><th>{t('settings.colForm')}</th><th>{t('settings.colStrength')}</th><th>{t('settings.colManufacturer')}</th>{canEdit && <th><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>
              {rows.map(drug => (
                <tr key={drug.id}>
                  <td><span className="font-semibold">{drug.name}</span>{!drug.is_active && <span className="tag ml-2">{t('common.inactive')}</span>}{drug.generic_name && <span className="block text-sm text-mute">{drug.generic_name}</span>}</td>
                  <td className={drug.form ? undefined : 'card-hide'}>{drug.form || <span className="text-mute">–</span>}</td>
                  <td className={drug.strength ? undefined : 'card-hide'}>{drug.strength || <span className="text-mute">–</span>}</td>
                  <td className={drug.manufacturer ? undefined : 'card-hide'}>{drug.manufacturer || <span className="text-mute">–</span>}</td>
                  {canEdit && <td className="card-side">
                    <span className="flex justify-end gap-1.5">
                      <button type="button" className="btn btn-sm" aria-label={`Edit ${drug.name}`} onClick={() => setEditing(drug)}>{Icons.edit}{t('common.edit', 'Edit')}</button>
                      {drug.is_active
                        ? <button type="button" className="btn btn-danger btn-sm" aria-label={`Deactivate ${drug.name}`} onClick={() => setDeactivating(drug)}>{Icons.ban}{t('settings.deactivate')}</button>
                        : <button type="button" className="btn btn-sm" aria-label={`Activate ${drug.name}`} disabled={updateDrug.isPending} onClick={() => void setActive(drug, true).then(() => toast.success('Drug activated'), () => undefined)}>{Icons.check}{t('settings.activate')}</button>}
                    </span>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}

      {editing && <DrugModal drug={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {deactivating && (
        <ConfirmModal icon={Icons.ban} title={`Deactivate ${deactivating.name}?`} save={t('settings.deactivate')} done="Drug deactivated" onClose={() => setDeactivating(null)}
          onSave={() => setActive(deactivating, false)} failed="Could not deactivate the drug.">
          <p>Doctors can no longer pick it, and it leaves this list. To use it again you have to add it again. Past prescriptions keep it.</p>
        </ConfirmModal>
      )}
    </Sheet>
  )
}
