import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getPatientAiSummary } from '../api/patients'
import { fmtDateTime, utc } from '../utils/format'
import { Icons } from './Icons'
import { Loading, LoadError } from './ui'

export function AiChartSummary({ patientId }: { patientId: number }) {
  const [open, setOpen] = useState(false)
  const summary = useQuery({ queryKey: ['patientAiSummary', patientId], queryFn: () => getPatientAiSummary(patientId), enabled: open && !!patientId })
  return (
    <details className="sheet group print:hidden" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="sheet-head">
        <h2>AI chart summary</h2>
        <span className="ml-auto text-mute group-open:rotate-180">{Icons.chevronDown}</span>
      </summary>
      <div className="sheet-pad text-base">
        <p className="text-sm text-mute">AI draft made from recorded visits. Check it against the chart before you use it.</p>
        {summary.isLoading ? <Loading rows={4} label="Loading summary…" className="px-0 pb-0" />
          : summary.isError ? <LoadError what="the summary" onRetry={() => void summary.refetch()} className="mx-0 mt-3 mb-0" />
          : <>
            <p className="mt-3 whitespace-pre-wrap">{summary.data?.summary_text || 'No summary has been written yet.'}</p>
            {summary.data?.last_updated_at && <p className="mt-3 text-sm text-mute">Written {fmtDateTime(utc(summary.data.last_updated_at))}</p>}
          </>}
      </div>
    </details>
  )
}
