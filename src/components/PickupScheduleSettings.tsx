import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import api from '../api/axios'
import { SaveBar } from '../pages/settings/parts'
import { useUnsaved } from '../pages/settings/helpers'
import { Icons } from './Icons'
import { Empty, Loading, LoadError, Sheet } from './ui'

type Slot = { start: string; duration: number; capacity: number }
type Schedule = { slots: Slot[] }

const MAX_SLOTS = 48

/** 07:30 for a slot of 60 minutes from 06:30. */
const endOf = ({ start, duration }: Slot) => {
  if (!start || !duration) return '–'
  const [hours, minutes] = start.split(':').map(Number)
  const end = hours * 60 + minutes + duration
  return end > 1440 ? 'After midnight' : `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`
}

export default function PickupScheduleSettings({ onUnsaved }: { onUnsaved?: (unsaved: boolean) => void }) {
  const client = useQueryClient()
  const [draft, setDraft] = useState<Slot[] | null>(null)
  const schedule = useQuery({
    queryKey: ['pickup-schedule'],
    queryFn: async () => (await api.get<Schedule>('/clinic/pickup-schedule')).data,
  })
  const slots = draft ?? schedule.data?.slots ?? []
  const save = useMutation({
    mutationFn: async (items: Slot[]) => (await api.put<Schedule>('/clinic/pickup-schedule', { slots: items })).data,
    onSuccess: (data) => {
      client.setQueryData(['pickup-schedule'], data)
      setDraft(null)
      toast.success('Pickup slots saved')
    },
  })
  useUnsaved(!!draft, onUnsaved)

  const title = 'Home sample pickup'
  // A refresh that fails must not take the form away with what was typed in it.
  if (schedule.isError && !schedule.data) return <Sheet title={title}><LoadError what="the pickup slots" onRetry={() => void schedule.refetch()} /></Sheet>

  const updateSlot = (index: number, changes: Partial<Slot>) =>
    setDraft(slots.map((slot, position) => position === index ? { ...slot, ...changes } : slot))

  return (
    <Sheet title={title} sub="Times patients can choose when a lab sample is collected at home. They repeat on every working day, in the clinic's local time."
      actions={<button type="button" className="btn" disabled={schedule.isPending || slots.length >= MAX_SLOTS || save.isPending} onClick={() => setDraft([...slots, { start: '', duration: 60, capacity: 1 }])}>{Icons.plus}Add slot</button>}>
      <form onSubmit={event => { event.preventDefault(); save.mutate(slots) }}>
        {schedule.isPending ? <Loading shape="table" rows={4} label="Loading pickup slots…" /> : slots.length === 0 ? <Empty title="No pickup slots" sub="Patients cannot book a home pickup until you add one." /> : (
          <fieldset disabled={save.isPending} className="min-w-0">
            <table className="data-table is-cards">
              <thead><tr><th>Starts</th><th>Minutes</th><th>Ends</th><th>Most pickups</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {slots.map((slot, index) => (
                  <tr key={index}>
                    <td data-label="Starts"><input type="time" required className="input md:!w-32" aria-label={`Start of slot ${index + 1}`} value={slot.start} onChange={event => updateSlot(index, { start: event.target.value })} /></td>
                    <td data-label="Minutes"><input type="number" min={5} max={720} required className="input md:!w-24" aria-label={`Minutes in slot ${index + 1}`} value={slot.duration || ''} onChange={event => updateSlot(index, { duration: Number(event.target.value) })} /></td>
                    <td data-label="Ends" className="tabular-nums">{endOf(slot)}</td>
                    <td data-label="Most pickups"><input type="number" min={1} max={1000} required className="input md:!w-24" aria-label={`Most pickups in slot ${index + 1}`} value={slot.capacity || ''} onChange={event => updateSlot(index, { capacity: Number(event.target.value) })} /></td>
                    <td className="card-side"><button type="button" className="btn btn-danger btn-sm" aria-label={`Remove slot ${index + 1}`} onClick={() => setDraft(slots.filter((_, position) => position !== index))}>{Icons.trash}Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        )}
        <SaveBar unsaved={!!draft} saving={save.isPending} save="Save pickup slots" onDiscard={() => { setDraft(null); save.reset() }}
          error={save.isError ? 'Could not save. Check that slots have valid times, do not overlap and end by midnight.' : undefined} />
      </form>
    </Sheet>
  )
}
