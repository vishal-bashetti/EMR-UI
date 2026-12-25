import { useState } from 'react'
import { LinkedLabReports } from '../../components/LinkedLabReports'
import { Combo } from '../../components/Combo'
import type { ComboOption } from '../../components/Combo'
import { Icons } from '../../components/Icons'
import { RangeFlag } from '../../components/ui'
import { fmtMoney, fmtShortDate, plural } from '../../utils/format'
import { rangeStatus } from '../../utils/clinical'
import type { LabResult, VisitLabOrderIntent } from '../../types'
import { Entry } from './entries'

export interface LabItem { id: number; name: string; price: number; lis_code?: string; lis_test_codes?: string[] }

const ORDER_STATUS = {
  PENDING: 'Waiting to be sent to the lab',
  PROCESSING: 'Being sent to the lab',
  ACCEPTED: 'Sent to the lab',
  FAILED: 'Could not be sent. It will be tried again on its own.',
}

function Results({ items }: { items: LabResult[] }) {
  return (
    <ul className="mb-3.5 divide-y divide-line rounded-md bg-well px-3.5 py-1">
      {items.map(result => (
        <li key={result.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
          <span className="min-w-0 flex-1 font-medium">{result.test_name}</span>
          {result.result_value
            ? <span className="tabular-nums"><b className="font-semibold">{result.result_value}</b> {result.unit} <RangeFlag status={rangeStatus(result.result_value, result.reference_range)} />{result.reference_range && <span className="text-sm text-mute"> normal {result.reference_range}</span>}</span>
            : <span className="text-mute">{result.status === 'Pending' ? 'Waiting for a result' : result.status}</span>}
          <span className="w-14 text-right text-sm text-mute">{fmtShortDate(result.result_date || result.ordered_date)}</span>
        </li>
      ))}
    </ul>
  )
}

export function LabsEntry({ finished, ordered, tests, packages, onTests, onPackages, search, onSearch, testCatalog, packageCatalog, searching, searchFailed, past, order, lisConfigured, lisConnected, patientId }: {
  /** Ordered at this visit, result already in. */
  finished: LabResult[]
  /** On their way already, so nobody orders them again. */
  ordered: LabResult[]
  tests: LabItem[]; packages: LabItem[]
  onTests: (change: (items: LabItem[]) => LabItem[]) => void; onPackages: (change: (items: LabItem[]) => LabItem[]) => void
  search: string; onSearch: (value: string) => void
  testCatalog?: LabItem[]; packageCatalog?: LabItem[]; searching: boolean; searchFailed: boolean
  past?: LabResult[]
  order: VisitLabOrderIntent | null
  lisConfigured: boolean; lisConnected: boolean
  patientId: number
}) {
  const [showPast, setShowPast] = useState(false)
  const foundPackages = [
    ...(packageCatalog ?? []).map(item => ({
      option: { key: `package-${item.id}`, label: item.name, end: item.price > 0 ? fmtMoney(item.price) : undefined, group: 'Packages' },
      pick: () => onPackages(items => items.some(other => other.id === item.id) ? items : [...items, item]),
    })),
  ]
  const foundTests = [
    ...(testCatalog ?? []).map(item => ({
      option: { key: `test-${item.id}`, label: item.name, end: item.price > 0 ? fmtMoney(item.price) : undefined, group: 'Tests' },
      pick: () => onTests(items => items.some(other => other.id === item.id) ? items : [...items, item]),
    })),
  ]
  // Packages match by the tests inside them, so a searched name is found under Tests first.
  const found: { option: ComboOption; pick: () => void }[] = search.trim() ? [...foundTests, ...foundPackages] : [...foundPackages, ...foundTests]
  const chosen = [
    ...packages.map(item => ({ ...item, key: `package-${item.id}`, note: 'package', remove: () => onPackages(items => items.filter(other => other.id !== item.id)) })),
    ...tests.map(item => ({ ...item, key: `test-${item.id}`, note: '', remove: () => onTests(items => items.filter(other => other.id !== item.id)) })),
  ]
  const total = chosen.reduce((sum, item) => sum + (item.price || 0), 0)

  return (
    <Entry id="labs" mark="Ix" title="Lab tests" tools={!!past?.length && <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>{Icons.clock}{showPast ? 'Hide past results' : `Past results (${past.length})`}</button>}>
      {showPast && past && <Results items={past} />}
      {finished.length > 0 && <>
        <p className="mb-1.5 text-sm text-mute">Results in for this visit</p>
        <Results items={finished} />
      </>}
      {ordered.length > 0 && <>
        <p className="mb-1.5 text-sm text-mute">Already ordered</p>
        <Results items={ordered} />
      </>}
      {order && (
        <div className="notice mb-3.5">
          <div><p className="font-semibold" aria-live="polite">{ORDER_STATUS[order.status]}{order.accession_number && `, number ${order.accession_number}`}</p>
            <p className="text-mute">{[...order.test_codes, ...order.package_codes].join(', ')}</p></div>
        </div>
      )}
      {order?.status === 'ACCEPTED' && order.accession_number
        ? <LinkedLabReports patientId={patientId} accessionNumber={order.accession_number} className="mb-3.5" />
        : !order && lisConfigured ? <LinkedLabReports patientId={patientId} className="mb-3.5" /> : null}

      {!order && <>
        {chosen.length > 0 && <>
          <ul className="flex flex-wrap gap-2">
            {chosen.map(item => (
              <li key={item.key} className="chip"><span className="font-medium text-pen">{item.name}</span>{item.price > 0 && <span className="text-sm text-mute tabular-nums">{fmtMoney(item.price)}</span>}{item.note && <span className="text-sm text-mute">{item.note}</span>}
                <button type="button" className="x-btn" aria-label={`Remove ${item.name}`} onClick={item.remove}>{Icons.x}</button></li>
            ))}
          </ul>
          <p className="mt-2 mb-3 text-sm text-mute tabular-nums">{plural(chosen.length, 'test')}{total > 0 && `, ${fmtMoney(total)}`}. Ordered when you sign or save to wait for results.</p>
        </>}
        <Combo label="Add a lab test or package" value={search} onChange={onSearch} options={found.map(item => item.option)} placeholder="Add a lab test or package" leftover="Not ordered yet. Choose a test from the list."
          message={searchFailed ? 'Could not load the test list. Try again.' : found.length ? undefined : searching ? 'Looking…' : search ? `No test called “${search}”.` : undefined}
          onPick={option => { found.find(item => item.option.key === option.key)?.pick(); onSearch('') }} />
        {lisConnected && <p className="field-hint">Orders go straight to the lab system.</p>}
      </>}
    </Entry>
  )
}
