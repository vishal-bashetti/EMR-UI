import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { useClinicalTemplates, useCreateClinicalTemplate } from '../../hooks/useClinicalTemplates'
import { getDiagnosisSuggestions, getTreatmentSuggestions } from '../../api/visits'
import { SuggestionInput } from '../../components/SuggestionInput'
import { MenuButton } from '../../components/MenuButton'
import { Field, Modal } from '../../components/ui'
import { Icons } from '../../components/Icons'
import { cn } from '../../utils/cn'
import { fmtDay } from '../../utils/format'
import { readVitals } from '../../utils/clinical'
import type { VitalConfig, VitalEntry } from '../../types'
import { pen } from './copied'
import type { CopiedVisit } from './copied'

export interface ComplaintRow { complaint: string; from_date: string; duration: string }
export interface DiagnosisRow { diagnosis: string; date: string }
export interface TreatmentRow { treatment: string; due_date: string }

export type SectionKey = 'complaints' | 'notes' | 'vitals' | 'diagnoses' | 'treatments' | 'prescriptions' | 'labs' | 'followup'

export function Entry({ id, mark, title, tools, children }: { id: SectionKey; mark: string; title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <section id={`visit-section-${id}`} className="entry" aria-label={title}>
      <div className="entry-mark" aria-hidden="true">{mark}</div>
      <div className="entry-body">
        <div className="entry-head"><h2>{title}</h2>{tools && <div className="entry-tools">{tools}</div>}</div>
        {children}
      </div>
    </section>
  )
}

const AddRow = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" onClick={onClick} className="btn btn-quiet btn-sm -ml-2">{Icons.plus}{label}</button>
)
const RemoveRow = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" onClick={onClick} className="x-btn" aria-label={label} data-tip={label}>{Icons.x}</button>
)

/** A text field that can be filled from the clinic's saved texts, and saved as one. */
export function TemplateField({ label, value, onChange, placeholder, type, multiline = true, hint, className, inputClassName }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; type: string; multiline?: boolean; hint?: string; className?: string; inputClassName?: string
}) {
  const id = useId()
  const { data: templates } = useClinicalTemplates()
  const create = useCreateClinicalTemplate()
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const matching = templates?.filter(template => template.type === type) ?? []
  const shared = { id, className: cn('input', inputClassName), value, placeholder, 'aria-describedby': hint ? `${id}-hint` : undefined }

  const save = async () => {
    if (!name.trim()) return
    try {
      await create.mutateAsync({ name: name.trim(), type, content: value })
      toast.success('Saved text added')
      setNaming(false); setName('')
    } catch { /* the reason is shown by the shared error message */ }
  }

  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex min-h-7 items-end justify-between gap-2">
        <label htmlFor={id} className="field-label">{label}</label>
        {(matching.length > 0 || value.trim()) && (
          <MenuButton className="btn-quiet btn-sm -mr-2 !min-h-7 !font-normal" items={[
            ...matching.map(template => ({ label: template.name, onSelect: () => onChange(value ? `${value}\n${template.content}` : template.content || '') })),
            ...(value.trim() ? [{ label: 'Save this text for next time', icon: Icons.plus, onSelect: () => setNaming(true) }] : []),
          ]}>Saved texts</MenuButton>
        )}
      </div>
      {multiline
        ? <textarea {...shared} onChange={event => onChange(event.target.value)} />
        : <input {...shared} onChange={event => onChange(event.target.value)} />}
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
      <Modal open={naming} onClose={() => setNaming(false)} size="sm" title="Save this text" sub={`It will be offered under “${label}” in every visit.`}
        footer={<><button type="button" className="btn" onClick={() => setNaming(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={!name.trim() || create.isPending} onClick={() => void save()}>{Icons.check}{create.isPending ? 'Saving…' : 'Save text'}</button></>}>
        <Field label="Name"><input data-autofocus className="input" value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void save() } }} placeholder="Diabetes diet advice" /></Field>
      </Modal>
    </div>
  )
}

export function ComplaintsEntry({ reason, onReason, rows, onAdd, onRemove, onUpdate, copied }: {
  reason: string; onReason: (value: string) => void
  rows: ComplaintRow[]; onAdd: () => void; onRemove: (index: number) => void
  onUpdate: (index: number, field: keyof ComplaintRow, value: string) => void
  copied: CopiedVisit | null
}) {
  const { t } = useTranslation()
  return (
    <Entry id="complaints" mark="C/O" title={t('visit.complaints')}>
      <TemplateField type="reason" label={t('visit.reason')} value={reason} onChange={onReason} placeholder={t('visit.reasonPlaceholder')} multiline={false} inputClassName={pen(reason, copied?.reason)} className="mb-3.5" />
      {rows.map((row, index) => {
        const name = row.complaint || `complaint ${index + 1}`, ink = pen(row.complaint, copied?.complaints)
        return (
          <div key={index} className="note-row note-row-3">
            <input autoFocus={!row.complaint} className={cn('input', ink)} aria-label={t('visit.complaint')} value={row.complaint} onChange={event => onUpdate(index, 'complaint', event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && row.complaint) { event.preventDefault(); onAdd() } }} placeholder={t('visit.complaintPlaceholder')} />
            <input className={cn('input', ink)} type="date" aria-label={`${t('visit.fromDate')}, ${name}`} title={t('visit.fromDate')} value={row.from_date} onChange={event => onUpdate(index, 'from_date', event.target.value)} />
            <input className={cn('input', ink)} aria-label={`${t('visit.duration')}, ${name}`} value={row.duration} onChange={event => onUpdate(index, 'duration', event.target.value)} placeholder={t('visit.durationPlaceholder')} />
            <RemoveRow onClick={() => onRemove(index)} label={`Remove ${name}`} />
          </div>
        )
      })}
      <AddRow onClick={onAdd} label={t('visit.addComplaint')} />
    </Entry>
  )
}

export function NotesEntry({ notes, onNotes, quickNotes, onQuickNotes, copied, children }: {
  notes: string; onNotes: (value: string) => void; quickNotes: string; onQuickNotes: (value: string) => void; copied: CopiedVisit | null; children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Entry id="notes" mark="H/O" title="History and notes">
      <TemplateField type="notes" label={t('visit.notes')} value={notes} onChange={onNotes} placeholder={t('visit.notesPlaceholder')} hint="Stays in the record. Not printed." inputClassName={cn('min-h-24', pen(notes, copied?.notes))} />
      <TemplateField type="quickNotes" label={t('visit.quickNotes')} value={quickNotes} onChange={onQuickNotes} placeholder={t('visit.quickNotesPlaceholder')} hint="Printed on the visit report as clinical notes." inputClassName={cn('min-h-0', pen(quickNotes, copied?.quickNotes))} className="mt-2.5" />
      {children}
    </Entry>
  )
}

/** Keeps the place of the boxes, so the note does not slide down while someone types above or below. */
export function VitalsLoading() {
  const { t } = useTranslation()
  return (
    <Entry id="vitals" mark="O/E" title={t('visit.vitals')}>
      <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-x-3 gap-y-3.5">
        <span className="sr-only">Loading…</span>
        {Array.from({ length: 8 }, (_, box) => <span key={box} aria-hidden="true" className="grid h-[86px] content-start gap-2 pt-1"><span className="skeleton h-3 w-16" /><span className="skeleton h-9" /></span>)}
      </div>
    </Entry>
  )
}

export function VitalsEntry({ configs, values, onChange, last, lastDate }: {
  configs: VitalConfig[]; values: Record<number, string>; onChange: (id: number, value: string) => void; last?: VitalEntry[]; lastDate?: string
}) {
  const { t } = useTranslation()
  const readings = readVitals(configs, [], last)
  return (
    <Entry id="vitals" mark="O/E" title={t('visit.vitals')}>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-x-3 gap-y-3.5">
        {configs.map((config, index) => {
          const { label, unit, kind, previous } = readings[index]
          const computed = config.data_type === 'computed'
          const id = `vital-${config.id}`, value = values[config.id] || ''
          return (
            <div key={config.id} className="min-w-0">
              <label htmlFor={id} className="field-label truncate" title={config.name}>{label}</label>
              <div className="vital-box"><input id={id} className={cn('input vital-input', value && !computed && 'text-pen')} type={['float', 'integer', 'number'].includes(config.data_type) ? 'number' : 'text'} inputMode={kind === 'bp' ? 'text' : 'decimal'}
                step={config.data_type === 'float' ? 'any' : undefined} value={value} readOnly={computed} tabIndex={computed ? -1 : undefined} aria-describedby={`${id}-last`}
                onChange={event => onChange(config.id, event.target.value)} onWheel={event => event.currentTarget.blur()} />{unit && <span>{unit}</span>}</div>
              <p id={`${id}-last`} className="mt-1 text-sm text-mute tabular-nums" title={previous && lastDate ? lastDate : undefined}>
                {/* Height hardly changes, so it can be used again. A pressure or weight must be measured. */}
                {computed ? 'Worked out for you' : previous && kind === 'height' && !value ? <button type="button" className="link" onClick={() => onChange(config.id, previous)}>Use {previous} again</button> : previous ? `Was ${previous}` : ' '}
              </p>
            </div>
          )
        })}
      </div>
    </Entry>
  )
}

export function DiagnosesEntry({ rows, onAdd, onRemove, onUpdate, readOnly, copied }: {
  rows: DiagnosisRow[]; onAdd: () => void; onRemove: (index: number) => void; onUpdate: (index: number, field: keyof DiagnosisRow, value: string) => void; readOnly?: boolean; copied: CopiedVisit | null
}) {
  const { t } = useTranslation()
  return (
    <Entry id="diagnoses" mark="Dx" title={t('visit.diagnoses')}>
      {rows.map((row, index) => {
        const name = row.diagnosis || `diagnosis ${index + 1}`, ink = pen(row.diagnosis, copied?.diagnoses)
        return (
          <div key={index} className="note-row note-row-2">
            <SuggestionInput autoFocus={!row.diagnosis} className={ink} label={t('visit.diagnosis')} value={row.diagnosis} onChange={value => onUpdate(index, 'diagnosis', value)} fetchSuggestions={getDiagnosisSuggestions} placeholder={t('visit.diagnosisPlaceholder')} disabled={readOnly} onEnter={row.diagnosis ? onAdd : undefined} />
            <input className={cn('input', ink)} type="date" aria-label={`${t('visit.date')}, ${name}`} title={t('visit.date')} value={row.date} onChange={event => onUpdate(index, 'date', event.target.value)} disabled={readOnly} />
            {!readOnly && <RemoveRow onClick={() => onRemove(index)} label={`Remove ${name}`} />}
          </div>
        )
      })}
      {readOnly ? !rows.length && <p className="text-mute">{t('visit.noDiagnoses')}</p> : <AddRow onClick={onAdd} label={t('visit.addDiagnosis')} />}
    </Entry>
  )
}

export function TreatmentsEntry({ rows, onAdd, onRemove, onUpdate, readOnly, advice, onAdvice, onReadPlan, copied }: {
  rows: TreatmentRow[]; onAdd: () => void; onRemove: (index: number) => void; onUpdate: (index: number, field: keyof TreatmentRow, value: string) => void; readOnly?: boolean
  advice: string; onAdvice: (value: string) => void; onReadPlan?: () => void; copied: CopiedVisit | null
}) {
  const { t } = useTranslation()
  return (
    <Entry id="treatments" mark="Tx" title={t('visit.treatments')} tools={onReadPlan && !readOnly && <button type="button" className="btn btn-quiet btn-sm" onClick={onReadPlan}>Turn a written plan into steps</button>}>
      {rows.map((row, index) => {
        const name = row.treatment || `treatment ${index + 1}`, ink = pen(row.treatment, copied?.treatments)
        return (
          <div key={index} className="note-row note-row-2">
            <SuggestionInput autoFocus={!row.treatment} className={ink} label={t('visit.treatment')} value={row.treatment} onChange={value => onUpdate(index, 'treatment', value)} fetchSuggestions={getTreatmentSuggestions} placeholder={t('visit.treatmentPlaceholder')} disabled={readOnly} onEnter={row.treatment ? onAdd : undefined} />
            <input className={cn('input', ink)} type="date" aria-label={`${t('visit.dueDate')}, ${name}`} title={t('visit.dueDate')} value={row.due_date} onChange={event => onUpdate(index, 'due_date', event.target.value)} disabled={readOnly} />
            {!readOnly && <RemoveRow onClick={() => onRemove(index)} label={`Remove ${name}`} />}
          </div>
        )
      })}
      {readOnly ? !rows.length && <p className="text-mute">{t('visit.noTreatments')}</p> : <AddRow onClick={onAdd} label={t('visit.addTreatment')} />}
      <TemplateField type="advice" label={`${t('visit.advice')}, printed for the patient`} value={advice} onChange={onAdvice} placeholder={t('visit.advicePlaceholder')} inputClassName={pen(advice, copied?.advice)} className="mt-2.5" />
    </Entry>
  )
}

const FOLLOWUPS = [{ label: '1 week', days: 7 }, { label: '2 weeks', days: 14 }, { label: '1 month', months: 1 }, { label: '3 months', months: 3 }, { label: '6 months', months: 6 }]

export function FollowupEntry({ days, months, date, copied, onDays, onMonths, onDate }: {
  days: number | ''; months: number | ''; date: string; copied: CopiedVisit | null
  onDays: (value: string) => void; onMonths: (value: string) => void; onDate: (value: string) => void
}) {
  const falls = new Date()
  if (date) falls.setTime(+new Date(`${date}T12:00:00`))
  else if (days) falls.setDate(falls.getDate() + days)
  else if (months) falls.setMonth(falls.getMonth() + months)
  const chosen = !!(date || days || months)
  return (
    <Entry id="followup" mark="F/U" title="Follow-up" tools={chosen && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onDate('')}>Clear</button>}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Come back in">
        {FOLLOWUPS.map(item => {
          const on = item.days ? days === item.days : months === item.months
          return <button key={item.label} type="button" className="pick" aria-pressed={on} onClick={() => on ? onDate('') : item.days ? onDays(String(item.days)) : onMonths(String(item.months))}>{item.label}</button>
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="w-20"><label htmlFor="followup-days" className="field-label">Days</label><input id="followup-days" type="number" min="1" className={cn('input', pen(String(days), copied?.followupDays))} value={days} onChange={event => onDays(event.target.value)} /></div>
        <div className="w-20"><label htmlFor="followup-months" className="field-label">or months</label><input id="followup-months" type="number" min="1" className={cn('input', months && 'text-pen')} value={months} onChange={event => onMonths(event.target.value)} /></div>
        <div className="w-40"><label htmlFor="followup-date" className="field-label">or on this day</label><input id="followup-date" type="date" className={cn('input', date && 'text-pen')} value={date} onChange={event => onDate(event.target.value)} /></div>
        {chosen && <p className="pb-2 font-medium" role="status">{fmtDay(falls)}</p>}
      </div>
    </Entry>
  )
}
