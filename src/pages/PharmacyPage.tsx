import type { ReactNode } from 'react'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { toast } from 'react-toastify'
import api from '../api/axios'
import { useMe } from '../hooks/useUsers'
import { Icons } from '../components/Icons'
import { Dose, Empty, Loading, LoadError, Modal, PageHead, SearchBox, Sheet, ShowMore, Tabs } from '../components/ui'
import { cn } from '../utils/cn'
import { ageSex, fmtDateTime, fmtShortDate, fmtTime, patientName, personName, plural, utc } from '../utils/format'
import { can, localDate } from '../utils/workflow'
import type { Patient } from '../types'

interface PharmacyItem {
  id: number
  molecule: string
  name: string
  morning: string | null
  afternoon: string | null
  evening: string | null
  night: string | null
  when: string | null
  details: string | null
  /** The API does not send this yet. The column appears as soon as it does. */
  duration_days?: number | null
}

interface PharmacyOrder {
  id: number
  date_prescribed: string
  notes: string | null
  status: string | null
  patient: Pick<Patient, 'id' | 'first_name' | 'last_name' | 'dob' | 'gender' | 'opd_number'>
  doctor: { id: number; username: string }
  items: PharmacyItem[]
}

type Stage = 'waiting' | 'processing' | 'fulfilled' | 'picked up' | 'cancelled'

/** The list, and the changes to it that are on their way. */
const LIST = ['pharmacy', 'orders'], CHANGE = ['pharmacy', 'status']

/** Older prescriptions drawn at a time. */
const PAGE = 50

const stages: Stage[] = ['waiting', 'processing', 'fulfilled', 'picked up', 'cancelled']
const stageName: Record<Stage, string> = { waiting: 'Waiting', processing: 'Being prepared', fulfilled: 'Ready to collect', 'picked up': 'Collected', cancelled: 'Cancelled' }

/** The one thing to do next, the status the API knows it by, and the words afterwards. */
const nextStep: Partial<Record<Stage, { status: string; label: string; icon: ReactNode; done: string }>> = {
  waiting: { status: 'Processing', label: 'Start preparing', icon: Icons.pill, done: 'being prepared' },
  processing: { status: 'Fulfilled', label: 'Mark as ready', icon: Icons.check, done: 'ready to collect' },
  fulfilled: { status: 'Picked Up', label: 'Mark as collected', icon: Icons.bag, done: 'collected' },
}

/** New prescriptions arrive as "Pending", which is the same thing as waiting. */
const stageOf = (order: PharmacyOrder) => {
  const status = (order.status || 'Pending').toLowerCase()
  return (status === 'pending' ? 'waiting' : status) as Stage
}
const isToday = (order: PharmacyOrder) => localDate(new Date(utc(order.date_prescribed))) === localDate()
const rank = (order: PharmacyOrder) => stages.indexOf(stageOf(order))

function StageSign({ order }: { order: PharmacyOrder }) {
  const stage = stageOf(order)
  const icon = { waiting: Icons.ring, processing: Icons.dot, fulfilled: Icons.check, 'picked up': Icons.check, cancelled: Icons.minus }[stage]
  return (
    <span className={cn('status', stage === 'processing' && 'status-now', stage === 'fulfilled' && 'status-ok font-semibold', (stage === 'picked up' || stage === 'cancelled') && 'text-mute')}>
      {icon}{stageName[stage] ?? order.status}
    </span>
  )
}

function Medicines({ items }: { items: PharmacyItem[] }) {
  if (!items.length) return <p className="px-5 pb-5 text-mute">No medicines are written on this prescription.</p>
  const hasDays = items.some(item => item.duration_days !== undefined)
  return (
    <table className="data-table is-cards">
      <thead>
        <tr><th>Medicine</th><th>Morning, afternoon, evening, night</th>{hasDays && <th className="num">Days</th>}<th>When</th></tr>
      </thead>
      <tbody>
        {items.map(item => {
          const isTimed = [item.morning, item.afternoon, item.evening, item.night].some(value => value?.trim())
          return (
            <tr key={item.id} className="max-md:gap-y-2.5">
              <td className="md:py-4">
                <span className="block text-xl font-semibold">{item.name}</span>
                {item.details && <span className="mt-1 block text-lg whitespace-pre-line">{item.details}</span>}
              </td>
              <td className="md:py-4 [&_.dose]:grid-cols-[repeat(4,minmax(40px,auto))] [&_.dose]:text-xl [&_.dose]:leading-9">
                {isTimed ? <Dose morning={item.morning} afternoon={item.afternoon} evening={item.evening} night={item.night} /> : <span className="text-md text-mute">No times written</span>}
              </td>
              {hasDays && <td data-label="Days" className="num text-xl font-semibold max-md:text-left md:py-4">{item.duration_days ?? <span className="text-md font-normal text-mute">Not written</span>}</td>}
              <td className="text-lg md:py-4">{item.when || <span className="text-md text-mute">Not written</span>}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function PharmacyPage() {
  const queryClient = useQueryClient()
  const { data: me } = useMe()
  const canManage = can(me, 'manage_pharmacy')
  const [filter, setFilter] = useState<'all' | Stage>('all')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  const [shown, setShown] = useState(PAGE)
  // On a phone the queue and the prescription take turns.
  const [readingId, setReadingId] = useState<number | null>(null)
  const isReading = readingId !== null
  const [cancelling, setCancelling] = useState<PharmacyOrder | null>(null)

  const queue = useQuery<PharmacyOrder[]>({
    queryKey: LIST,
    queryFn: async () => {
      const res = await api.get('/pharmacy/orders')
      return res.data
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
  })

  // A step shows at once, on top of the list. Each prescription has its own, so one that is refused takes no other back.
  const [steps, setSteps] = useState<Record<number, string>>({})
  // The server leaves out what was written before today as soon as it is ready. What is made ready here stays until it is collected.
  const [ready, setReady] = useState<PharmacyOrder[]>([])
  const listedByServer = queue.data ?? []
  const orders = [...listedByServer, ...ready.filter(order => !listedByServer.some(row => row.id === order.id))].map(order => steps[order.id] ? { ...order, status: steps[order.id] } : order)
  const updateStatus = useMutation({
    mutationKey: CHANGE,
    mutationFn: async ({ order, status }: { order: PharmacyOrder; status: string; done: string }) => {
      await api.put(`/pharmacy/orders/${order.id}/status`, { status }, { quiet: true })
    },
    // Cancelling cannot be taken back, so that dialog waits for the server.
    onMutate: ({ order, status }) => { if (status !== 'Cancelled') setSteps(current => ({ ...current, [order.id]: status })) },
    onSuccess: async (_, { order, status, done }) => {
      const { id } = order
      toast.success(`${patientName(order.patient)}: ${done}`)
      setReady(current => [...current.filter(row => row.id !== id), ...(status === 'Fulfilled' ? [{ ...order, status }] : [])])
      // A list that was asked for before this change still has the old step in it.
      await queryClient.cancelQueries({ queryKey: LIST })
      queryClient.setQueryData<PharmacyOrder[]>(LIST, rows => status === 'Cancelled' ? rows?.filter(row => row.id !== id) : rows?.map(row => row.id === id ? { ...row, status } : row))
      // Nothing left to do on this one: go on with the queue, unless another one was opened meanwhile.
      if (status === 'Picked Up' || status === 'Cancelled') {
        setCancelling(current => current?.id === id ? null : current)
        setOpenId(current => current === id ? null : current)
        setReadingId(current => current === id ? null : current)
      }
    },
    onError: (error, { order }) => {
      const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
      const stage = stageName[stageOf(order)] ?? order.status
      toast.error(`${patientName(order.patient)}: not saved, still “${stage}”. ${typeof detail === 'string' ? detail : 'Check the connection and try again.'}`)
    },
    onSettled: (_data, _error, { order }) => {
      setSteps(current => { const next = { ...current }; delete next[order.id]; return next })
      if (queryClient.isMutating({ mutationKey: CHANGE }) === 1) void queryClient.invalidateQueries({ queryKey: LIST })
    },
  })
  const isCancelling = updateStatus.isPending && updateStatus.variables.status === 'Cancelled'

  const count = (stage: Stage) => orders.filter(order => stageOf(order) === stage).length
  const wanted = search.trim().toLowerCase()
  const visible = orders.filter(order => (filter === 'all' || stageOf(order) === filter)
    && (!wanted || `${patientName(order.patient)} ${order.patient.opd_number ?? ''}`.toLowerCase().includes(wanted)))
  // Today is worked through first come, first served. Older ones stay below, newest first.
  const today = visible.filter(isToday).sort((a, b) => rank(a) - rank(b) || +new Date(a.date_prescribed) - +new Date(b.date_prescribed))
  const earlier = visible.filter(order => !isToday(order)).sort((a, b) => +new Date(b.date_prescribed) - +new Date(a.date_prescribed))
  // Prescriptions nobody collected pile up over the months, so the older ones are drawn in steps.
  const earlierShown = earlier.slice(0, shown)
  const listed = [...today, ...earlier]

  // Once one is open it stays open while the list refreshes, so nobody acts on another patient's by mistake.
  const open = orders.find(order => order.id === openId)
  if (openId === null && listed.length) setOpenId((listed.find(order => nextStep[stageOf(order)]) ?? listed[0]).id)

  const showFirstOf = (next: 'all' | Stage) => { setFilter(next); setShown(PAGE); setOpenId(null); setReadingId(null) }
  const step = open && nextStep[stageOf(open)]
  const canCancel = !!open && ['waiting', 'processing'].includes(stageOf(open))

  const group = (title: string, list: PharmacyOrder[]) => list.length > 0 && (
    <section aria-label={title}>
      <h2 className="px-5 pt-3 pb-1.5 text-sm font-medium text-mute">{title}</h2>
      <ul className="divide-y divide-line">
        {list.map(order => (
          <li key={order.id}>
            <button type="button" aria-current={order.id === open?.id ? 'true' : undefined} onClick={() => { setOpenId(order.id); setReadingId(order.id) }}
              className={cn('grid w-full gap-0.5 px-5 py-3 text-left focus-visible:-outline-offset-2', order.id === open?.id ? 'md:bg-pen-tint' : 'hover:bg-well')}>
              <span className="font-semibold">{patientName(order.patient)}</span>
              <span className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-mute">
                <span className="tabular-nums">{plural(order.items.length, 'medicine')}, {isToday(order) ? fmtTime(utc(order.date_prescribed)) : fmtShortDate(utc(order.date_prescribed))}</span>
                <StageSign order={order} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <div className="page md:flex md:h-full md:flex-col">
      <PageHead title="Pharmacy" sub={queue.data ? `${count('waiting')} waiting, ${count('processing')} being prepared, ${count('fulfilled')} ready to collect` : ' '} />

      <Sheet label="Prescriptions" className="md:flex md:min-h-[440px] md:flex-1 md:flex-col">
        <Tabs label="Show" className={cn('flex-none', isReading && 'max-md:hidden')} value={filter} onChange={showFirstOf} items={[
          { key: 'all', label: 'All', count: queue.data ? orders.length : null },
          // The API leaves cancelled prescriptions out, so an always-empty tab would only mislead.
          ...stages.filter(stage => stage !== 'cancelled' || filter === stage || count(stage) > 0).map(stage => ({ key: stage, label: stageName[stage], count: queue.data ? count(stage) : null })),
        ]} />

        {queue.isPending ? <Loading shape="split" rows={6} label="Loading prescriptions…" />
          : !queue.data ? <LoadError what="the prescriptions" onRetry={() => void queue.refetch()} className="mt-5" />
          : <>
            {queue.isError && <LoadError what="the latest prescriptions, so this list may be out of date" onRetry={() => void queue.refetch()} className="mt-3 mb-3 flex-none" />}
            {orders.length === 0 ? <Empty title="No prescriptions" sub="A prescription appears here when the doctor signs the visit." /> : (
              <div className="grid min-h-0 flex-1 divide-line md:grid-cols-[minmax(250px,330px)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:divide-x">
                <div className={cn('min-w-0 md:overflow-y-auto', isReading && 'max-md:hidden')}>
                  <SearchBox value={search} onChange={value => { setSearch(value); setShown(PAGE) }} label="Find by patient name or OPD number" placeholder="Patient name or OPD number" className="mx-3 mt-3 mb-1" />
                  {group('Today', today)}
                  {group('Before today', earlierShown)}
                  <ShowMore shown={earlierShown.length} total={earlier.length} step={PAGE} onMore={() => setShown(shown + PAGE)} />
                  {visible.length === 0 && <Empty title={wanted ? 'No patient matches' : 'None right now'} action={<button type="button" className="btn" onClick={() => { setSearch(''); showFirstOf('all') }}>Show all</button>} />}
                </div>

                {open ? (
                  <article aria-label={`Prescription for ${patientName(open.patient)}`} className={cn('min-w-0 md:overflow-y-auto', !isReading && 'max-md:hidden')}>
                    <button type="button" className="btn btn-quiet m-2 md:hidden" onClick={() => setReadingId(null)}>{Icons.chevronLeft}All prescriptions</button>
                    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 pb-4 max-md:px-4 max-md:pt-1">
                      <div className="min-w-0">
                        <h2 className="text-2xl">{patientName(open.patient)}</h2>
                        <p className="text-md">{[ageSex(open.patient), open.patient.opd_number].filter(Boolean).join(', ')}</p>
                        <p className="text-mute tabular-nums">Dr. {personName(open.doctor.username)}, {fmtDateTime(utc(open.date_prescribed))}</p>
                      </div>
                      <StageSign order={open} />
                    </header>
                    <Medicines items={open.items} />
                    {open.notes && <div className="border-t border-line px-5 py-4 max-md:px-4"><h3 className="text-mute">Note from the doctor</h3><p className="text-lg whitespace-pre-line">{open.notes}</p></div>}
                    {canManage && (step || canCancel) && (
                      <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-b-[10px] border-t border-line bg-sheet px-5 py-3.5 max-md:px-4">
                        {canCancel && <button type="button" className="btn btn-danger" disabled={open.id in steps} onClick={() => setCancelling(open)}>{Icons.ban}Cancel prescription</button>}
                        {step && <button type="button" className="btn btn-primary ml-auto max-md:flex-1" disabled={open.id in steps}
                          // The next step takes the place of this button. The second press of a double click must not take that one too.
                          onClick={event => { if (event.detail < 2) updateStatus.mutate({ order: open, status: step.status, done: step.done }) }}>{step.icon}{step.label}</button>}
                      </footer>
                    )}
                  </article>
                ) : (
                  <div className={cn('p-5', !isReading && 'max-md:hidden')}>
                    <p className="text-mute">{openId === null ? 'Choose a prescription to read it.' : 'This prescription is no longer in the list. Choose another one.'}</p>
                    <button type="button" className="btn mt-3 md:hidden" onClick={() => setReadingId(null)}>{Icons.chevronLeft}All prescriptions</button>
                  </div>
                )}
              </div>
            )}
          </>}
      </Sheet>

      <Modal open={!!cancelling} onClose={() => setCancelling(null)} size="sm" title="Cancel this prescription?" footer={<>
        <button type="button" className="btn" onClick={() => setCancelling(null)}>Keep it</button>
        <button type="button" className="btn btn-danger" disabled={isCancelling} onClick={() => cancelling && updateStatus.mutate({ order: cancelling, status: 'Cancelled', done: 'prescription cancelled' })}>{Icons.ban}{isCancelling ? 'Cancelling…' : 'Cancel prescription'}</button>
      </>}>
        <p>{plural(cancelling?.items.length ?? 0, 'medicine')} for {patientName(cancelling?.patient)}. It leaves this list and cannot be brought back from here.</p>
      </Modal>
    </div>
  )
}
