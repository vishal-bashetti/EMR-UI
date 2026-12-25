import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { useComboCatalog, useCreateComboCatalogItem, useCreateLabCatalogItem, useLabCatalog, useUpdateComboCatalogItem, useUpdateLabCatalogItem } from '../../hooks/useLabResults'
import { useLISStatus } from '../../hooks/useLISIntegration'
import { Icons } from '../../components/Icons'
import { Empty, Field, Loading, LoadError, Notice, SearchBox, Sheet } from '../../components/ui'
import { fmtMoney, plural } from '../../utils/format'
import { ConfirmModal, FormModal } from './parts'
import { counted } from './helpers'
import type { LabCatalogItem, LabComboCatalogItem } from '../../types'

const priceText = (price: number) => price ? String(price) : ''

function TestModal({ test, onClose }: { test?: LabCatalogItem; onClose: () => void }) {
  const { t } = useTranslation()
  const createItem = useCreateLabCatalogItem()
  const updateItem = useUpdateLabCatalogItem()
  const [form, setForm] = useState({ name: test?.name ?? '', description: test?.description || '', price: priceText(test?.price ?? 0) })
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }))
  const save = () => {
    const data = { name: form.name, description: form.description || null, price: Number(form.price) || 0, is_active: test?.is_active ?? true }
    return test ? updateItem.mutateAsync({ id: test.id, data }) : createItem.mutateAsync(data)
  }
  return (
    <FormModal title={test ? `Edit ${test.name}` : t('settings.addTest')} onClose={onClose} onSave={save}
      save={test ? 'Save test' : t('settings.addTest')} done={test ? 'Test saved' : 'Test added'} failed="Could not save the test.">
      <Field label={t('settings.testName')} required><input data-autofocus className="input" value={form.name} onChange={set('name')} placeholder="e.g. Complete Blood Count" /></Field>
      <Field label={t('settings.description')}><input className="input" value={form.description} onChange={set('description')} placeholder={t('settings.descriptionPlaceholder')} /></Field>
      <Field label={t('settings.price')} hint="Empty means free."><input type="number" step="0.01" className="input" value={form.price} onChange={set('price')} /></Field>
    </FormModal>
  )
}

function ComboModal({ combo, tests, onClose }: { combo?: LabComboCatalogItem; tests: LabCatalogItem[]; onClose: () => void }) {
  const { t } = useTranslation()
  const createCombo = useCreateComboCatalogItem()
  const updateCombo = useUpdateComboCatalogItem()
  const [form, setForm] = useState({ name: combo?.name ?? '', price: priceText(combo?.price ?? 0), test_ids: combo?.test_ids ?? [] })
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const shown = tests.filter(test => !wanted || test.name.toLowerCase().includes(wanted))
  const save = () => {
    const data = { name: form.name, price: Number(form.price) || 0, test_ids: form.test_ids, is_active: combo?.is_active ?? true }
    return combo ? updateCombo.mutateAsync({ id: combo.id, data }) : createCombo.mutateAsync(data)
  }
  return (
    <FormModal title={combo ? `Edit ${combo.name}` : 'Add combo'} sub="Several tests ordered together for one price." onClose={onClose} onSave={save} disabled={form.test_ids.length === 0}
      save={combo ? 'Save combo' : 'Add combo'} done={combo ? 'Combo saved' : 'Combo added'} failed="Could not save the combo.">
      <Field label="Combo name" required><input data-autofocus className="input" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="e.g. General Health Panel" /></Field>
      <Field label={t('settings.price')} hint="Empty means free."><input type="number" step="0.01" className="input" value={form.price} onChange={event => setForm(current => ({ ...current, price: event.target.value }))} /></Field>
      <div role="group" aria-label="Tests in this combo">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3>Tests in this combo <span className="font-normal text-mute">{form.test_ids.length ? `${form.test_ids.length} chosen` : 'Choose at least one'}</span></h3>
          {tests.length > 12 && <SearchBox value={search} onChange={setSearch} label="Filter the tests" placeholder="Filter tests" className="w-44 max-md:w-full" />}
        </div>
        {tests.length === 0 ? <p className="text-mute">Add single tests first.</p>
          : shown.length === 0 ? <p className="text-mute">No tests match.</p>
          : <div className="grid gap-x-6 sm:grid-cols-2">
            {shown.map(test => (
              <label key={test.id} className="check py-1.5">
                <input type="checkbox" checked={form.test_ids.includes(test.id)} onChange={event => setForm(current => ({
                  ...current, test_ids: event.target.checked ? [...current.test_ids, test.id] : current.test_ids.filter(id => id !== test.id),
                }))} />
                {test.name}
              </label>
            ))}
          </div>}
      </div>
    </FormModal>
  )
}

function RowActions({ name, active, busy, onEdit, onDeactivate, onActivate }: { name: string; active: boolean; busy: boolean; onEdit: () => void; onDeactivate: () => void; onActivate: () => void }) {
  const { t } = useTranslation()
  return (
    <td className="card-side">
      <span className="flex justify-end gap-1.5">
        <button type="button" className="btn btn-sm" aria-label={`Edit ${name}`} onClick={onEdit}>{Icons.edit}{t('common.edit', 'Edit')}</button>
        {active
          ? <button type="button" className="btn btn-danger btn-sm" aria-label={`Deactivate ${name}`} onClick={onDeactivate}>{Icons.ban}{t('settings.deactivate', 'Deactivate')}</button>
          : <button type="button" className="btn btn-sm" aria-label={`Activate ${name}`} disabled={busy} onClick={onActivate}>{Icons.check}{t('settings.activate', 'Activate')}</button>}
      </span>
    </td>
  )
}

type Dialog = { kind: 'test' | 'stopTest'; test?: LabCatalogItem } | { kind: 'combo' | 'stopCombo'; combo?: LabComboCatalogItem }

export default function LabCatalogSection({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const lis = useLISStatus()
  const tests = useLabCatalog()
  const combos = useComboCatalog()
  const updateItem = useUpdateLabCatalogItem()
  const updateCombo = useUpdateComboCatalogItem()
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)

  // With a lab system set up, both lists come from it even while it is offline, so nothing can be edited here.
  const fromLis = !!lis.data?.configured
  const editable = canEdit && !!lis.data && !fromLis
  // The list hooks wait for the lab system's status, so without any status neither list was loaded. A later refresh that fails keeps them.
  const failed = lis.isError && !lis.data ? lis : null
  const wanted = search.trim().toLowerCase()
  const testRows = (tests.data ?? []).filter(test => !wanted || [test.name, test.description].filter(Boolean).join(' ').toLowerCase().includes(wanted))

  const setTestActive = (test: LabCatalogItem, is_active: boolean) => updateItem.mutateAsync({ id: test.id, data: { name: test.name, description: test.description || null, price: test.price || 0, is_active } })
  const setComboActive = (combo: LabComboCatalogItem, is_active: boolean) => updateCombo.mutateAsync({ id: combo.id, data: { name: combo.name, price: combo.price || 0, test_ids: combo.test_ids, is_active } })

  const price = (value: number) => value > 0 ? fmtMoney(value) : <span className="text-mute">{t('common.free')}</span>
  const contents = (combo: LabComboCatalogItem) => {
    const names = combo.lis_test_codes
      ? combo.lis_test_codes.map(code => tests.data?.find(test => test.lis_code === code)?.name ?? code)
      : combo.test_ids.map(id => tests.data?.find(test => test.id === id)?.name).filter(Boolean)
    const hidden = combo.lis_test_codes ? 0 : combo.test_ids.length - names.length
    return [...names, ...(hidden > 0 ? [plural(hidden, 'test not in the list', 'tests not in the list')] : [])].join(', ')
  }

  return (
    <div className="grid gap-4">
      {fromLis && (lis.data?.connected
        ? <Notice>Tests, combos and prices come from the connected lab system (LIS). Change them there.</Notice>
        : <Notice tone="warn" title="The lab system is not answering">Tests and combos come from it, so they may be missing below. Check the connection under Lab system (LIS).</Notice>)}

      <Sheet title={counted(t('settings.labCatalogCount', { count: tests.data?.length ?? 0 }), !!tests.data && !tests.isLoading && !failed)} sub="Tests doctors can order, with the price that goes on the bill."
        actions={<>
          {(tests.isLoading || !!tests.data?.length) && <SearchBox value={search} onChange={setSearch} label="Filter the tests" placeholder="Filter this list" className="w-48 max-md:flex-1" />}
          {(editable || (canEdit && lis.isPending)) && <button type="button" className="btn btn-primary" disabled={!editable} onClick={() => setDialog({ kind: 'test' })}>{Icons.plus}{t('settings.addTest')}</button>}
        </>}>
        {tests.isLoading ? <Loading shape="table" rows={8} label="Loading lab tests…" />
          : failed || (tests.isError && !tests.data?.length) ? <LoadError what="the lab tests" onRetry={() => void (failed ?? tests).refetch()} />
          : !tests.data?.length ? <Empty title={t('settings.noLabTests')} />
          : testRows.length === 0 ? <Empty title="No tests match" action={<button type="button" className="btn" onClick={() => setSearch('')}>Show all tests</button>} />
          : (
            <table className="data-table is-cards">
              <thead><tr><th>{t('settings.colTestName')}</th><th>{t('settings.colDescription')}</th><th className="!text-right">{t('settings.colPrice')}</th>{editable && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {testRows.map(test => (
                  <tr key={test.id}>
                    <td><span className="font-semibold">{test.name}</span>{!test.is_active && <span className="tag ml-2">{t('common.inactive')}</span>}</td>
                    <td className={test.description ? 'text-mute' : 'card-hide text-mute'}>{test.description || '–'}</td>
                    <td className="num">{price(test.price)}</td>
                    {editable && <RowActions name={test.name} active={test.is_active} busy={updateItem.isPending} onEdit={() => setDialog({ kind: 'test', test })} onDeactivate={() => setDialog({ kind: 'stopTest', test })}
                      onActivate={() => void setTestActive(test, true).then(() => toast.success('Test activated'), () => undefined)} />}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </Sheet>

      {/* Comes after the tests: it names them, and it does not slide down when they arrive. */}
      {!tests.isLoading && <Sheet title={counted(`Combo tests (${combos.data?.length})`, !!combos.data && !combos.isLoading && !failed)} sub="Several tests ordered together for one price."
        actions={editable && <button type="button" className="btn" onClick={() => setDialog({ kind: 'combo' })}>{Icons.plus}Add combo</button>}>
        {combos.isLoading ? <Loading shape="table" rows={2} label="Loading combo tests…" />
          : failed || (combos.isError && !combos.data?.length) ? <LoadError what="the combo tests" onRetry={() => void (failed ?? combos).refetch()} />
          : !combos.data?.length ? <Empty title="No combo tests yet" />
          : (
            <table className="data-table is-cards">
              <thead><tr><th>Combo</th><th>Tests in it</th><th className="!text-right">{t('settings.colPrice')}</th>{editable && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {combos.data.map(combo => (
                  <tr key={combo.id}>
                    <td><span className="font-semibold">{combo.name}</span>{!combo.is_active && <span className="tag ml-2">{t('common.inactive')}</span>}</td>
                    <td className="text-mute">{contents(combo) || 'None listed'}</td>
                    <td className="num">{price(combo.price)}</td>
                    {editable && <RowActions name={combo.name} active={combo.is_active} busy={updateCombo.isPending} onEdit={() => setDialog({ kind: 'combo', combo })} onDeactivate={() => setDialog({ kind: 'stopCombo', combo })}
                      onActivate={() => void setComboActive(combo, true).then(() => toast.success('Combo activated'), () => undefined)} />}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </Sheet>}

      {dialog?.kind === 'test' && <TestModal test={dialog.test} onClose={close} />}
      {dialog?.kind === 'combo' && <ComboModal combo={dialog.combo} tests={tests.data ?? []} onClose={close} />}
      {dialog?.kind === 'stopTest' && dialog.test && (
        <ConfirmModal icon={Icons.ban} title={`Deactivate ${dialog.test.name}?`} save={t('settings.deactivate', 'Deactivate')} done="Test deactivated" onClose={close}
          onSave={() => setTestActive(dialog.test!, false)} failed="Could not deactivate the test.">
          <p>It is marked inactive. You can activate it again here.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === 'stopCombo' && dialog.combo && (
        <ConfirmModal icon={Icons.ban} title={`Deactivate ${dialog.combo.name}?`} save={t('settings.deactivate', 'Deactivate')} done="Combo deactivated" onClose={close}
          onSave={() => setComboActive(dialog.combo!, false)} failed="Could not deactivate the combo.">
          <p>It is marked inactive. You can activate it again here.</p>
        </ConfirmModal>
      )}
    </div>
  )
}
