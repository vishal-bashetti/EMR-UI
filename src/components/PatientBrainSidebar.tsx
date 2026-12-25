import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getPatientBrain, getPatientOpenLoops, type PatientBrainData } from '../api/patientBrain'
import { fmtTime } from '../utils/format'
import { Icons } from './Icons'
import { OpenItems } from './OpenLoopsModal'
import { Loading, LoadError, Sheet } from './ui'

interface PatientBrainSidebarProps {
  patientId: number
  onOpenPG: (prompt?: string) => void
  onOpenPrepareBrief: () => void
  onOpenChanges: () => void
  onOpenLoops: () => void
  onOpenMedIntelligence: () => void
  onOpenTrends: () => void
}

const SHOWN = 3

function Flagged({ title, items }: { title: string; items: PatientBrainData['needs_attention'] }) {
  const [all, setAll] = useState(false)
  if (!items.length) return null
  return (
    <section>
      <h3 className="text-md">{title}</h3>
      <ul className="divide-y divide-line">
        {items.slice(0, all ? undefined : SHOWN).map((item, index) => <li key={index} className="py-2"><p className="font-semibold">{item.title}</p><p className="text-mute tabular-nums">{item.detail.replace(/\s*->\s*/g, ' to ')}</p></li>)}
      </ul>
      {!all && items.length > SHOWN && <button type="button" className="link" onClick={() => setAll(true)}>Show {items.length - SHOWN} more</button>}
    </section>
  )
}

export function PatientBrainSidebar({
  patientId,
  onOpenPG,
  onOpenPrepareBrief,
  onOpenChanges,
  onOpenLoops,
  onOpenMedIntelligence,
  onOpenTrends,
}: PatientBrainSidebarProps) {
  const summary = useQuery<PatientBrainData>({
    queryKey: ['patientBrain', patientId],
    queryFn: () => getPatientBrain(patientId),
    staleTime: 30000,
  })
  // The summary fails for some patients and can be half an hour old, so open items come from their own list.
  const openItems = useQuery({ queryKey: ['openLoops', patientId], queryFn: () => getPatientOpenLoops(patientId) })

  const brain = summary.data
  const loops = openItems.data ?? brain?.open_loops ?? []
  // Both parts come in at once. One by one, the second pushes the first down while it is being read.
  const isWaiting = summary.isLoading || openItems.isLoading
  const failed = [summary, openItems].filter(query => query.isError)
  const attention = brain?.needs_attention.filter(item => item.type !== 'overdue_loop') ?? []
  const openCount = loops.filter(loop => loop.status === 'pending' || loop.status === 'overdue').length

  const links: { label: string; count?: number; open: () => void }[] = [
    { label: 'Before you see them', open: onOpenPrepareBrief },
    { label: 'What changed since the last visit', count: brain?.recent_changes_count, open: onOpenChanges },
    { label: 'Things still open', count: openItems.data || brain ? openCount : undefined, open: onOpenLoops },
    { label: 'Medicine history', open: onOpenMedIntelligence },
    { label: 'Lab trends', open: onOpenTrends },
    { label: 'Ask about this patient', open: () => onOpenPG() },
  ]

  return (
    <aside aria-label="At a glance">
      {/* The server writes this time in UTC, without saying so. */}
      <Sheet title="At a glance" sub={isWaiting ? '\u00a0' : brain && `As of ${fmtTime(`${brain.generated_at.replace(' ', 'T')}Z`)}`}>
        <div className="sheet-pad grid gap-4 text-base">
          {isWaiting ? <Loading rows={11} label="Loading the summary…" className="px-0 pt-1 pb-6" /> : <>
          {failed.length > 0 && <LoadError className="mx-0 mb-0" onRetry={() => failed.forEach(query => void query.refetch())}
            what={`${[summary.isError && 'the summary', openItems.isError && 'the open items'].filter(Boolean).join(' and ')}${summary.isError ? '. Results that need a decision may be missing here' : ''}`} />}
          <Flagged title="Needs your decision" items={brain?.needs_decision ?? []} />
          <OpenItems title="Overdue" show="late" limit={SHOWN} loops={loops} />
          <Flagged title="Worth checking" items={attention} />
          {/* Never shown before the part above is there. They would slide down just as someone presses one. */}
          <ul className="-mx-2.5 border-t border-line pt-2">
            {links.map(link => (
              <li key={link.label}>
                <button type="button" className="menu-item" onClick={link.open}>
                  <span className="min-w-0 flex-1">{link.label}</span>
                  {link.count !== undefined && <span className="text-mute tabular-nums">{link.count}</span>}
                  {Icons.chevronRight}
                </button>
              </li>
            ))}
          </ul>
          </>}
        </div>
      </Sheet>
    </aside>
  )
}
