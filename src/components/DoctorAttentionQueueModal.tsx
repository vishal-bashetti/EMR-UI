import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getClinicAttentionQueue } from '../api/patientBrain'
import { Empty, Loading, LoadError, Modal } from './ui'

interface DoctorAttentionQueueModalProps {
  isOpen: boolean
  onClose: () => void
}
type Item = { patient_id: number; patient_name: string; opd_number?: string; title: string; detail?: string }

export function DoctorAttentionQueueModal({ isOpen, onClose }: DoctorAttentionQueueModalProps) {
  const [page, setPage] = useState(1)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const { data: queue, isLoading, isError, refetch } = useQuery({
    queryKey: ['clinicAttentionQueue', today, page],
    queryFn: () => getClinicAttentionQueue(page),
    enabled: isOpen,
  })
  const groups: { title: string; items: Item[] }[] = queue ? [
    { title: 'Needs your decision', items: queue.needs_decision },
    { title: 'Worth checking', items: queue.needs_attention },
    { title: 'Good to know', items: queue.fyi },
  ].filter(group => group.items.length) : []

  return (
    <Modal open={isOpen} onClose={onClose} size="md" title="What needs attention" sub="From the records of patients with an appointment today"
      footer={queue && (page > 1 || queue.has_next) ? <>
        <span aria-live="polite" className="mr-auto text-sm text-mute">{Math.min(queue.scanned_patients, queue.total_patients)} of {queue.total_patients} patients checked</span>
        <button type="button" className="btn" disabled={page === 1 || isLoading} onClick={() => setPage(value => value - 1)}>Previous</button>
        <button type="button" className="btn" disabled={!queue.has_next || isLoading} onClick={() => setPage(value => value + 1)}>Next patients</button>
      </> : undefined}>
      {isLoading ? <Loading rows={4} label="Checking patient records…" className="px-0" />
        : isError ? <LoadError what="this list" onRetry={() => void refetch()} className="mx-0" />
        : !groups.length ? <Empty title={queue?.total_patients === 0 ? 'No appointments today' : 'Nothing needs attention here'} sub={queue?.has_next ? 'Not every patient has been checked yet. Choose Next patients to go on.' : undefined} />
        : groups.map(group => (
          <section key={group.title} className="mb-5 last:mb-0">
            <h3 className="mb-1 text-md">{group.title}</h3>
            <ul className="divide-y divide-line">
              {group.items.map((item, index) => (
                <li key={index}>
                  <Link to={`/patients/${item.patient_id}`} onClick={onClose} className="-mx-2 flex items-start justify-between gap-4 rounded-md px-2 py-2.5 text-ink no-underline hover:bg-pen-tint">
                    <span className="min-w-0"><span className="block font-semibold">{item.title}</span>{item.detail && <span className="block text-mute tabular-nums">{item.detail.replace(/\s*->\s*/g, ' to ')}</span>}</span>
                    <span className="flex-none text-right"><span className="block text-pen">{item.patient_name}</span><span className="block text-sm text-mute">{item.opd_number}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </Modal>
  )
}
