import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import api from '../api/axios'
import { useClinicClosures, type ClinicClosures } from '../hooks/useClinicClosures'
import { SaveBar } from '../pages/settings/parts'
import { errorText, useUnsaved } from '../pages/settings/helpers'
import { fmtDate, fmtDay } from '../utils/format'
import { localDate } from '../utils/workflow'
import { cn } from '../utils/cn'
import { Field, Loading, LoadError, Sheet } from './ui'
import { Icons } from './Icons'

/** Sunday is 0, the same numbering the server uses. */
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function ClinicHolidaysSettings({ onUnsaved }: { onUnsaved?: (unsaved: boolean) => void }) {
  const closures = useClinicClosures()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<ClinicClosures | null>(null)
  const [date, setDate] = useState('')
  const [name, setName] = useState('')
  const [dateError, setDateError] = useState('')
  const form = draft || closures.data || { weekly_days_off: [], holidays: [] }
  const save = useMutation({
    mutationFn: () => api.put<ClinicClosures>('/settings/closures', form),
    onSuccess: response => {
      queryClient.setQueryData(['clinicClosures'], response.data)
      setDraft(null)
      toast.success('Holidays saved')
    },
  })
  useUnsaved(!!draft, onUnsaved)

  const title = 'Holidays and days off'
  const isLoading = closures.isPending
  // A refresh that fails must not take the form away with what was typed in it.
  if (closures.isError && !closures.data) return <Sheet title={title}><LoadError what="the holidays" onRetry={() => void closures.refetch()} /></Sheet>

  const toggleDay = (index: number) => setDraft({
    ...form, weekly_days_off: form.weekly_days_off.includes(index) ? form.weekly_days_off.filter(day => day !== index) : [...form.weekly_days_off, index],
  })
  const addHoliday = (event: FormEvent) => {
    event.preventDefault()
    if (form.holidays.some(holiday => holiday.date === date)) {
      setDateError('A holiday already exists for this date.')
      return
    }
    setDraft({ ...form, holidays: [...form.holidays, { date, name: name.trim() }].sort((a, b) => a.date.localeCompare(b.date)) })
    setDate('')
    setName('')
    setDateError('')
  }
  const today = localDate()

  return (
    <Sheet title={title} sub="New bookings are blocked on these days, for every doctor. Appointments already booked stay, so you can move them.">
      <div className="sheet-pad" role="group" aria-labelledby="weekly-days-off">
        <h3 id="weekly-days-off">Closed every week on</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {isLoading ? WEEK.map(day => <span key={day} aria-hidden="true" className="pick skeleton inline-flex items-center border-transparent text-transparent">{day}</span>)
            : WEEK.map((day, index) => <button key={day} type="button" className="pick" aria-pressed={form.weekly_days_off.includes(index)} disabled={save.isPending} onClick={() => toggleDay(index)}>{day}</button>)}
        </div>
      </div>

      <div className="border-t border-line pt-4">
        <h3 className="px-5 max-md:px-4">Holidays</h3>
        <form onSubmit={addHoliday} className="flex flex-wrap items-start gap-3 px-5 pt-2 pb-4 max-md:px-4">
          <Field label="Date" required error={dateError} className="w-44 max-md:w-full"><input type="date" className="input" value={date} onChange={event => { setDate(event.target.value); setDateError('') }} /></Field>
          <Field label="Name" required className="min-w-40 flex-1"><input maxLength={120} className="input" value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Diwali" /></Field>
          <button type="submit" className="btn mt-[23px]" disabled={isLoading || save.isPending || !name.trim()}>{Icons.plus}Add holiday</button>
        </form>
        {isLoading ? <Loading rows={1} label="Loading holidays…" className="pt-1 pb-5" /> : form.holidays.length === 0 ? <p className="px-5 pb-5 text-mute max-md:px-4">No holidays added.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Name</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {form.holidays.map(holiday => (
                <tr key={holiday.date} className={cn(holiday.date < today && 'text-mute')}>
                  <td>{fmtDate(holiday.date)}<span className="block text-sm text-mute">{holiday.date < today ? 'Past' : fmtDay(holiday.date).split(' ')[0]}</span></td>
                  <td className="break-words">{holiday.name}</td>
                  <td className="text-right"><button type="button" className="btn btn-danger btn-sm" disabled={save.isPending} aria-label={`Remove ${holiday.name} on ${fmtDate(holiday.date)}`}
                    onClick={() => setDraft({ ...form, holidays: form.holidays.filter(item => item.date !== holiday.date) })}>{Icons.trash}Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <SaveBar unsaved={!!draft} saving={save.isPending} save="Save holidays" onSave={() => save.mutate()} onDiscard={() => { setDraft(null); save.reset() }}
        error={save.isError ? errorText(save.error, 'Could not save the holidays.') : undefined} />
    </Sheet>
  )
}
