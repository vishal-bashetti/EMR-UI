import { useState } from 'react'
import { useLabResultsHistory } from '../hooks/useLabResults'
import { fmtDate, utc } from '../utils/format'
import { rangeStatus } from '../utils/clinical'
import { Icons } from './Icons'
import { TrendChart } from './TrendChart'
import { LoadError, Loading, Modal, RangeFlag } from './ui'

/** Opens the earlier results of one test, as a line and as a list. */
export function LabTestGraph({ patientId, testName, referenceRange, unit }: { patientId: number; testName: string; referenceRange?: string | null; unit?: string | null }) {
  const [isOpen, setIsOpen] = useState(false)
  const { data, isPending, isError, refetch } = useLabResultsHistory(patientId, testName, 10, { enabled: isOpen })
  const history = (data ?? []).filter(result => result.result_value).map(result => ({ ...result, on: utc(result.result_date || result.ordered_date) }))
  const points = history.filter(result => /^-?\d+(\.\d+)?$/.test(result.result_value!.trim())).map(result => ({ date: result.on, value: Number(result.result_value) }))

  return (
    <>
      <button type="button" className="btn btn-quiet btn-sm" aria-label={`Earlier results of ${testName}`} onClick={() => setIsOpen(true)}>{Icons.reports}Trend</button>
      <Modal open={isOpen} onClose={() => setIsOpen(false)} title={testName} sub={referenceRange ? `Normal is ${referenceRange} ${unit ?? ''}` : undefined}>
        {isPending ? <Loading rows={3} className="px-0" /> : isError ? <LoadError what="earlier results" onRetry={() => void refetch()} className="mx-0" /> : !history.length ? <p className="text-mute">No result has been entered for this test yet.</p> : <>
          {points.length > 1 ? <TrendChart name={testName} points={points} range={referenceRange} unit={unit} height={190} /> : <p className="text-mute">One result so far. A line appears from the second one.</p>}
          <table className="data-table mt-4">
            <thead><tr><th scope="col" className="!pl-0">Date</th><th scope="col" className="num !pr-0">Result</th></tr></thead>
            <tbody>
              {history.map(result => (
                <tr key={result.id}><td className="!pl-0">{fmtDate(result.on)}</td><td className="num !pr-0"><RangeFlag status={rangeStatus(result.result_value, result.reference_range ?? referenceRange)} /> <b className="ml-1.5 font-semibold">{result.result_value}</b> {result.unit ?? unit}</td></tr>
              ))}
            </tbody>
          </table>
        </>}
      </Modal>
    </>
  )
}
