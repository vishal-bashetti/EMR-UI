import { useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getPatientOpenLoops, createOpenLoop, closeOpenLoop, type OpenLoopItem } from '../api/patientBrain'
import { fmtDate, plural } from '../utils/format'
import { Icons } from './Icons'
import { Empty, Field, Loading, LoadError, Modal, Notice, Tabs, VisitStatus } from './ui'

interface OpenLoopsModalProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
}

const TYPES: Record<string, string> = { investigation: 'Test', referral: 'Referral', follow_up: 'Follow-up', medication_review: 'Medicine review' }
const TIMES = [['7', '1 week'], ['14', '2 weeks'], ['30', '1 month'], ['90', '3 months'], ['180', '6 months']]

const isStillOpen = (loop: OpenLoopItem) => loop.status === 'pending' || loop.status === 'overdue'

/** Null when not overdue. The server can flag an old item as "not overdue", so its date counts too. */
const daysLate = (loop: OpenLoopItem) => {
  if (!isStillOpen(loop)) return null
  const days = loop.expected_date
    ? Math.round((new Date().setHours(0, 0, 0, 0) - new Date(`${loop.expected_date.slice(0, 10)}T00:00:00`).getTime()) / 86_400_000)
    : loop.days_overdue
  return days > 0 || loop.is_overdue || loop.status === 'overdue' ? Math.max(days || 0, 0) : null
}

/** Tests, referrals and follow-ups, overdue first. Every dialog uses this list, so "overdue" means the same everywhere. */
export function OpenItems({ loops, show = 'all', title, empty, limit = Infinity, action }: {
  loops: OpenLoopItem[]; show?: 'all' | 'open' | 'late'; title?: string; empty?: ReactNode; limit?: number; action?: (loop: OpenLoopItem) => ReactNode
}) {
  const rows = loops
    .map(loop => ({ loop, late: daysLate(loop) }))
    .filter(row => show === 'all' || (show === 'late' ? row.late !== null : isStillOpen(row.loop)))
  const rank = (row: typeof rows[number]) => row.late !== null ? 0 : isStillOpen(row.loop) ? 1 : 2
  rows.sort((a, b) => rank(a) - rank(b) || (b.late ?? 0) - (a.late ?? 0))
  if (!rows.length && !empty) return null

  return (
    <section>
      {title && <h3 className="mb-1 text-md">{title}</h3>}
      {!rows.length && empty}
      <ul className="divide-y divide-line">
        {rows.slice(0, limit).map(({ loop, late }) => (
          <li key={loop.id} className="flex items-center justify-between gap-4 py-2.5">
            <div className="min-w-0">
              <p className="font-semibold">{loop.description}</p>
              <p className="flex flex-wrap items-center gap-x-3 text-mute tabular-nums">
                {late !== null && <span className="flag">{late ? `${plural(late, 'day')} overdue` : 'Overdue'}</span>}
                {!isStillOpen(loop) && <VisitStatus status={loop.status === 'completed' ? 'Completed' : 'Cancelled'} />}
                <span>
                  {TYPES[loop.type] ?? loop.type.replace(/_/g, ' ')}
                  {loop.completed_at ? `, closed ${fmtDate(loop.completed_at)}` : loop.expected_date ? `, due ${fmtDate(loop.expected_date)}` : ', no date set'}
                </span>
              </p>
              {loop.completion_note && <p className="text-sm text-mute">{loop.completion_note}</p>}
            </div>
            {action?.(loop)}
          </li>
        ))}
      </ul>
      {rows.length > limit && <p className="text-mute">and {rows.length - limit} more</p>}
    </section>
  )
}

/** The key drops half-written text when another patient's chart opens. */
export function OpenLoopsModal(props: OpenLoopsModalProps) {
  return <OpenLoops key={props.patientId} {...props} />
}

function OpenLoops({ isOpen, onClose, patientId }: OpenLoopsModalProps) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed'>('pending')
  const [newDesc, setNewDesc] = useState('')
  const [newType, setNewType] = useState('investigation')
  const [newDays, setNewDays] = useState('30')
  const [showAddForm, setShowAddForm] = useState(false)

  const { data: loops, isLoading, isError, refetch } = useQuery<OpenLoopItem[]>({
    queryKey: ['openLoops', patientId],
    queryFn: () => getPatientOpenLoops(patientId),
    enabled: isOpen,
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['openLoops', patientId] })
    queryClient.invalidateQueries({ queryKey: ['patientBrain', patientId] })
  }

  const closeLoopMutation = useMutation({
    mutationFn: (loopId: number) => closeOpenLoop(patientId, loopId, 'Manually closed by clinician'),
    onSuccess: refresh,
  })

  const addLoopMutation = useMutation({
    mutationFn: () => {
      const expDate = new Date()
      expDate.setDate(expDate.getDate() + parseInt(newDays || '30'))
      return createOpenLoop(patientId, {
        type: newType,
        description: newDesc,
        expected_date: expDate.toISOString().split('T')[0],
      })
    },
    onSuccess: () => {
      setNewDesc('')
      setShowAddForm(false)
      refresh()
    },
  })

  const lists = {
    pending: loops?.filter(isStillOpen),
    completed: loops?.filter(loop => loop.status === 'completed'),
    all: loops,
  }
  const shown = lists[filter]

  return (
    <Modal open={isOpen} onClose={onClose} title="Things still open" sub="Tests, referrals and follow-ups that are not closed yet" keepOpen={showAddForm && !!newDesc}
      footer={showAddForm ? <>
        <button type="button" className="btn" onClick={() => setShowAddForm(false)}>Cancel</button>
        <button type="submit" form="open-item-form" className="btn btn-primary" disabled={!newDesc.trim() || addLoopMutation.isPending}>{Icons.check}{addLoopMutation.isPending ? 'Saving…' : 'Save item'}</button>
      </> : <button type="button" className="btn" onClick={() => setShowAddForm(true)}>{Icons.plus}Add item</button>}>

      {showAddForm && (
        <form id="open-item-form" className="mb-5 space-y-3" onSubmit={event => {
          event.preventDefault()
          if (newDesc.trim()) addLoopMutation.mutate()
        }}>
          <Field label="What needs to happen" required>
            <input className="input" autoFocus placeholder="Repeat HbA1c, review MRI report" value={newDesc} onChange={event => setNewDesc(event.target.value)} />
          </Field>
          <Field label="Kind">
            <select className="input" value={newType} onChange={event => setNewType(event.target.value)}>
              <option value="investigation">Test</option>
              <option value="referral">Referral</option>
              <option value="follow_up">Follow-up</option>
              <option value="medication_review">Medicine review</option>
            </select>
          </Field>
          <div role="group" aria-labelledby="open-item-due">
            <span id="open-item-due" className="field-label">Due in</span>
            <div className="flex flex-wrap gap-2">
              {TIMES.map(([days, label]) => <button key={days} type="button" className="pick" aria-pressed={newDays === days} onClick={() => setNewDays(days)}>{label}</button>)}
            </div>
          </div>
          {addLoopMutation.isError && <Notice tone="alert" role="alert">Could not save this item. Try again.</Notice>}
        </form>
      )}

      <Tabs label="Show" className="mb-1 px-0" value={filter} onChange={setFilter} items={[
        { key: 'pending', label: 'Still open', count: lists.pending?.length },
        { key: 'completed', label: 'Done', count: lists.completed?.length },
        { key: 'all', label: 'All', count: lists.all?.length },
      ]} />
      {closeLoopMutation.isError && <Notice tone="alert" role="alert" className="my-3">Could not mark it as done. Try again.</Notice>}
      {isError && <LoadError what={loops ? 'the latest list, this one may be out of date' : 'the list'} onRetry={() => void refetch()} className="mx-0 my-3" />}
      {isLoading ? <Loading rows={3} label="Loading open items…" className="px-0" />
        : shown && <OpenItems loops={shown}
          empty={<Empty title={filter === 'pending' ? 'Nothing is open' : filter === 'completed' ? 'Nothing closed yet' : 'No items yet'} sub={filter === 'completed' ? undefined : 'Tests, referrals and follow-ups you add here stay on this list until someone closes them.'} />}
          action={loop => loop.status !== 'completed' && (
            <button type="button" className="btn btn-sm flex-none" aria-label={`Mark as done: ${loop.description}`} disabled={closeLoopMutation.isPending} onClick={() => closeLoopMutation.mutate(loop.id)}>
              {Icons.check}{closeLoopMutation.isPending && closeLoopMutation.variables === loop.id ? 'Saving…' : 'Mark as done'}
            </button>
          )} />}
    </Modal>
  )
}
