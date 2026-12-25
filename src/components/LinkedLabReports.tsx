import { useQuery } from '@tanstack/react-query'
import api from '../api/axios'
import { fmtDateTime } from '../utils/format'
import { rangeStatus } from '../utils/clinical'
import { LoadError, RangeFlag } from './ui'

type LinkedLabReport = {
  id: string
  accessionNumber: string
  version: number
  releasedAt: string
  resultsSnapshot: {
    testName: string
    value: string | number | null
    unit: string | null
    referenceRange: string | null
    flag: string | null
    reviewerComment: string | null
  }[]
}

export function LinkedLabReports({ patientId, accessionNumber, className }: { patientId: number; accessionNumber?: string; className?: string }) {
  const title = accessionNumber ? 'Lab report for this visit' : 'Reports from the lab system'
  const reports = useQuery({
    queryKey: ['linkedLabReports', patientId, accessionNumber],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<LinkedLabReport[]>(`/integrations/lis/patients/${patientId}/reports`, {
        signal,
        params: accessionNumber ? { accession_number: accessionNumber } : undefined,
      })
      return data
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  })

  return (
    <section aria-label={title} className={className}>
      <h3 className="mb-1.5">{title}</h3>
      {reports.isPending && <p role="status" className="text-mute">Loading lab reports…</p>}
      {reports.isError && <LoadError what="the latest lab reports" onRetry={() => void reports.refetch()} className="mx-0 mb-0" />}
      {reports.isSuccess && reports.data.length === 0 && (
        <p className="text-mute">{accessionNumber ? 'Waiting for the lab to release this report.' : 'No reports released for this patient.'}</p>
      )}
      {reports.isSuccess && reports.data.map((report, index) => (
        <details key={report.id} open={index === 0} className="border-t border-line py-2.5 first-of-type:border-t-0">
          <summary className="font-medium">{report.accessionNumber}, {fmtDateTime(report.releasedAt)}{report.version > 1 && ` (corrected, version ${report.version})`}</summary>
          <table className="data-table mt-1.5">
            <thead><tr><th scope="col" className="!pl-0">Test</th><th scope="col" className="num">Result</th><th scope="col">Normal range</th></tr></thead>
            <tbody>
              {report.resultsSnapshot.map((result, row) => {
                const status = rangeStatus(result.value, result.referenceRange)
                return (
                  <tr key={row}>
                    <td className="!pl-0">{result.testName}{result.reviewerComment && <span className="block text-sm text-mute">{result.reviewerComment}</span>}</td>
                    <td className="num"><span className="font-semibold">{result.value ?? '—'}</span> {result.unit} {status ? <RangeFlag status={status} /> : result.flag && <span className="flag">{result.flag}</span>}</td>
                    <td className="tabular-nums">{result.referenceRange || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  )
}
