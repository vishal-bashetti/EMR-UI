import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { useDrugs, useCreateDrug } from '../../hooks/useDrugs'
import { Combo } from '../../components/Combo'
import { Icons } from '../../components/Icons'
import { cn } from '../../utils/cn'
import { matchesAllergy } from '../../utils/clinical'
import type { AllergyRecord } from '../../api/clinicalHistory'
import type { PrescriptionInput } from '../../types'
import { Entry } from './entries'
import type { CopiedVisit } from './copied'

const DOSES = ['morning', 'afternoon', 'evening', 'night'] as const
const FREQUENCIES = [
  { key: '1-0-0-0', label: 'Once a day (OD)' },
  { key: '1-0-1-0', label: 'Twice a day (BD)' },
  { key: '1-1-1-0', label: '3 times (TDS)' },
  { key: '1-1-1-1', label: '4 times (QID)' },
  { key: '0-0-0-1', label: 'At night (HS)' },
]

function MedicineRow({ row, index, copied, allergies, repeated, isNewName, onChange, onType, onRemove, onSaveName }: {
  row: PrescriptionInput; index: number; copied: CopiedVisit | null; allergies: AllergyRecord[]; repeated: boolean; isNewName: boolean
  onChange: (patch: Partial<PrescriptionInput>) => void; onType: (name: string) => void; onRemove: () => void; onSaveName: () => void
}) {
  const { t } = useTranslation()
  const old = !!copied?.medicines.includes(row.name)
  const name = row.name || `medicine ${index + 1}`
  const clashes = allergies.filter(allergy => matchesAllergy(row.name, allergy.allergen))
  const pattern = DOSES.map(slot => row[slot]?.trim() || '0').join('-')
  const isPreset = FREQUENCIES.some(item => item.key === pattern)

  return (
    <div className={cn('rx', clashes.length > 0 && 'rx-conflict')}>
      <div className="rx-line">
        <input className={cn('input font-semibold', !old && 'text-pen')} aria-label={`${t('visit.colDrug')} ${index + 1}`} value={row.name} onChange={event => { onChange({ name: event.target.value }); onType(event.target.value) }} />
        <div className="rx-cells">
          {DOSES.map(slot => {
            const id = `rx-${index}-${slot}`, value = row[slot] ?? ''
            return (
              <div key={slot}>
                <label htmlFor={id}>{t(`visit.short${slot[0].toUpperCase()}${slot.slice(1)}`)}</label>
                <input id={id} aria-label={`${name}, ${slot}`} inputMode="decimal" value={value} placeholder="0" onFocus={event => event.target.select()} onChange={event => onChange({ [slot]: event.target.value })}
                  className={cn(value.trim() && value.trim() !== '0' && 'on', !old && 'is-new')} />
              </div>
            )
          })}
        </div>
        <select className="input" aria-label={`How often, ${name}`} value={isPreset ? pattern : ''} onChange={event => {
          const [morning, afternoon, evening, night] = event.target.value.split('-')
          onChange({ morning, afternoon, evening, night })
        }}>
          {!isPreset && <option value="" disabled>{pattern === '0-0-0-0' ? 'How often?' : 'Own pattern'}</option>}
          {FREQUENCIES.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
        <select className="input" aria-label={`${t('visit.colWhen')}, ${name}`} value={row.when} onChange={event => onChange({ when: event.target.value })}>
          <option value="">Any time</option>
          <option value="Before food">{t('visit.whenBeforeFood')}</option>
          <option value="After food">{t('visit.whenAfterFood')}</option>
          <option value="With food">{t('visit.whenWithFood')}</option>
          <option value="At bedtime">{t('visit.whenAtBedtime')}</option>
          <option value="SOS">{t('visit.whenSos')}</option>
          {row.when && !['Before food', 'After food', 'With food', 'At bedtime', 'SOS'].includes(row.when) && <option value={row.when}>{row.when}</option>}
        </select>
        <div className="rx-days">
          <label htmlFor={`rx-${index}-days`}>Days</label>
          <input id={`rx-${index}-days`} aria-label={`Duration in days for ${name}`} inputMode="numeric" className={cn('input', !old && 'text-pen')} value={row.duration_days ?? ''} onChange={event => {
            const value = event.target.value
            if (value === '') onChange({ duration_days: null })
            else if (/^[1-9][0-9]*$/.test(value) && Number(value) <= 2147483647) onChange({ duration_days: Number(value) })
          }} />
        </div>
        <button type="button" className="x-btn" aria-label={`Remove ${name}`} data-tip={`Remove ${name}`} onClick={onRemove}>{Icons.x}</button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input className={cn('input input-ghost min-w-48 flex-1', !old && 'text-pen')} aria-label={`Note for the patient about ${name}`} value={row.details ?? ''} onChange={event => onChange({ details: event.target.value })} placeholder="Add a note for the patient" />
        {row.name.trim() && isNewName && <button type="button" className="btn btn-quiet btn-sm" onClick={onSaveName}>Save to medicine list</button>}
      </div>
      {clashes.map(allergy => (
        <p key={allergy.id} role="alert" className="mt-2.5 flex gap-2 text-alert">
          {Icons.alert}
          <span><strong>Do not give: allergic to {allergy.allergen}.</strong> <span className="text-ink">{[allergy.severity, 'reaction on record'].filter(Boolean).join(' ')}{allergy.reaction ? `, ${allergy.reaction.toLowerCase()}` : ''}. Remove it, or confirm it when you sign.</span></span>
        </p>
      ))}
      {repeated && <p role="status" className="mt-2.5 flex gap-2 text-warn">{Icons.alert}<span><strong>Listed twice.</strong> <span className="text-ink">{row.name} is already on this prescription.</span></span></p>}
    </div>
  )
}

export function MedicinesEntry({ rows, setRows, allergies, copied, onPrint, onHistory }: {
  rows: PrescriptionInput[]
  setRows: (change: (rows: PrescriptionInput[]) => PrescriptionInput[]) => void
  allergies: AllergyRecord[]
  copied: CopiedVisit | null
  onPrint?: () => void
  onHistory: () => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  // The name last typed by hand: only that one offers to be saved, the others came from a list.
  const [typedName, setTypedName] = useState<string | null>(null)
  const drugs = useDrugs(search)
  const create = useCreateDrug()
  const wanted = search.trim()

  const add = (name: string) => {
    setRows(current => [...current, { name, morning: '', afternoon: '', evening: '', night: '', when: '', details: '' }])
    setSearch('')
  }
  const saveName = async (name: string) => {
    try {
      await create.mutateAsync({ name, is_active: true })
      setTypedName(null)
      toast.success(`${name} saved to the medicine list`)
      return true
    } catch { return false }
  }
  const createAndAdd = async () => { if (wanted && !create.isPending && await saveName(wanted)) add(wanted) }

  const options = wanted ? (drugs.data ?? []).map(drug => ({
    key: String(drug.id), label: drug.strength && !drug.name.toLowerCase().includes(drug.strength.toLowerCase()) ? `${drug.name} ${drug.strength}` : drug.name, sub: drug.generic_name, end: drug.form,
  })) : []
  const message = !wanted ? undefined
    : drugs.isError ? 'Could not search the medicine list. Try again.'
    : drugs.isPending ? 'Looking…'
    : options.length ? undefined
    : <span className="flex items-center justify-between gap-3">“{wanted}” is not on the list.<button type="button" className="btn btn-sm" disabled={create.isPending} onClick={() => void createAndAdd()}>Add it</button></span>

  return (
    <Entry id="prescriptions" mark="Rx" title={t('visit.prescriptions')} tools={<>
      <button type="button" className="btn btn-quiet btn-sm" onClick={onHistory}>{Icons.clock}Medicine history</button>
      {onPrint && <button type="button" className="btn btn-quiet btn-sm" onClick={onPrint}>{Icons.print}Print</button>}
    </>}>
      {rows.map((row, index) => (
        <MedicineRow key={index} row={row} index={index} copied={copied} allergies={allergies}
          repeated={!!row.name.trim() && rows.findIndex(other => other.name.trim().toLowerCase() === row.name.trim().toLowerCase()) !== index}
          isNewName={row.name === typedName}
          onChange={patch => setRows(current => current.map((item, at) => at === index ? { ...item, ...patch } : item))}
          onType={setTypedName}
          onRemove={() => setRows(current => current.filter((_, at) => at !== index))}
          onSaveName={() => void saveName(row.name.trim())} />
      ))}
      <div className={cn(rows.length > 0 && 'mt-3')}>
        <Combo label="Add a medicine" placeholder={t('visit.drugSearchPlaceholder')} value={search} onChange={setSearch} options={options} message={message} leftover="Not prescribed yet. Choose a medicine from the list, or add it." onPick={option => add(option.label)}
          onEnter={() => { if (options.length === 1) add(options[0].label) }} />
      </div>
    </Entry>
  )
}
