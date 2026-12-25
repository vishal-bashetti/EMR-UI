import { useState } from 'react'
import { useDashboardStats } from '../hooks/useDashboardStats'
import type { PeriodStats } from '../hooks/useDashboardStats'
import { LoadError, PageHead, Segment, Sheet } from '../components/ui'
import { cn } from '../utils/cn'
import { fmtDay, fmtMoney, fmtShortDate, plural } from '../utils/format'

/** Every name on this page is known before the numbers are. So the page is drawn at once, and only the numbers follow. */
const Wait = ({ className }: { className?: string }) => <span aria-hidden="true" className={cn('skeleton my-[.2lh] h-[.6lh] w-14', className)} />

type TimeFilter = 'today' | 'this_week' | 'this_month'

const periods: { key: TimeFilter; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This week' },
  { key: 'this_month', label: 'This month' },
]

/** Weeks start on Monday, the same as in the API. */
function daysIn(period: TimeFilter) {
  const now = new Date()
  if (period === 'today') return fmtDay(now)
  const from = period === 'this_week'
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7)
    : new Date(now.getFullYear(), now.getMonth(), 1)
  return from.toDateString() === now.toDateString() ? fmtDay(now) : `${fmtShortDate(from)} to ${fmtShortDate(now)}`
}

const services = (stats?: PeriodStats) => [
  { name: 'Consultations', amount: stats?.consultations.revenue ?? 0 },
  { name: 'Lab tests', amount: stats?.blood_tests.revenue ?? 0 },
  { name: 'Other', amount: stats?.others?.revenue || 0 },
]
const modes = (stats?: PeriodStats) => Object.entries(stats?.payment_modes || {}).map(([name, amount]) => ({ name, amount }))
const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)

/** Amounts side by side. The bar only repeats the number beside it, so nothing depends on seeing it. */
function Bars({ rows, total, isLoading }: { rows: { name: string; amount: number }[]; total: number; isLoading?: boolean }) {
  const longest = Math.max(...rows.map(row => row.amount), 0)
  return (
    <dl className="sheet-pad grid gap-3.5">
      {rows.map(row => (
        <div key={row.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5" title={total > 0 && row.amount > 0 ? `${row.name}: ${fmtMoney(row.amount)}, ${Math.round(row.amount / total * 100)}% of ${fmtMoney(total)}` : undefined}>
          <dt>{row.name}</dt>
          <dd className="font-semibold tabular-nums">{isLoading ? <Wait /> : fmtMoney(row.amount)}</dd>
          <div aria-hidden="true" className="col-span-2 h-2">
            {row.amount > 0 && <div className="h-full min-w-0.5 rounded-r-[4px] bg-plot" style={{ width: `${row.amount / longest * 100}%` }} />}
          </div>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-line pt-3 font-semibold"><dt>Total</dt><dd className="tabular-nums">{isLoading ? <Wait /> : fmtMoney(total)}</dd></div>
    </dl>
  )
}

export default function ReportsPage() {
  const { data: stats, isPending, isError, refetch } = useDashboardStats()
  const [filter, setFilter] = useState<TimeFilter>('today')
  const current = stats?.[filter]

  const figures = [
    { name: 'Patients', value: current?.total_patients, note: 'each person counted once' },
    { name: 'Appointments', value: current?.consultations.total_appointments || 0, note: current && `for ${plural(current.consultations.patients, 'patient')}` },
    { name: 'Lab tests ordered', value: current?.blood_tests.total_tests || 0, note: current && `for ${plural(current.blood_tests.patients, 'patient')}` },
    { name: 'Money received', value: fmtMoney(sum(services(current))), note: 'from paid invoices' },
  ]
  const paid = modes(current).filter(mode => mode.amount !== 0)

  const compare = [
    { name: 'Patients', values: periods.map(({ key }) => stats?.[key].total_patients) },
    { name: 'Appointments', values: periods.map(({ key }) => stats?.[key].consultations.total_appointments || 0) },
    { name: 'Lab tests ordered', values: periods.map(({ key }) => stats?.[key].blood_tests.total_tests || 0) },
    ...['consultations', 'lab tests', 'other services'].map((name, index) => ({ name: `Money from ${name}`, values: periods.map(({ key }) => fmtMoney(services(stats?.[key])[index].amount)) })),
    { name: 'Money received', values: periods.map(({ key }) => fmtMoney(sum(services(stats?.[key])))), isTotal: true },
  ]

  return (
    <div className="page">
      <PageHead title="Reports" sub={daysIn(filter)}>
        <Segment label="Period" value={filter} onChange={setFilter} items={periods} />
      </PageHead>

      {isError && !stats ? <Sheet className="pt-5"><LoadError what="the reports" onRetry={() => void refetch()} /></Sheet>
        : <>
          {isPending && <p role="status" className="sr-only">Loading the reports…</p>}
          {isError && <LoadError what="the latest numbers, so these may be out of date" onRetry={() => void refetch()} className="mx-0 mb-4" />}
          <section aria-label="Key numbers" className="sheet mb-4">
            <dl className="grid grid-cols-2 gap-y-5 px-5 py-5 max-md:gap-x-4 max-md:px-4 md:grid-cols-4 md:divide-x md:divide-line">
              {figures.map(figure => (
                <div key={figure.name} className="flex min-w-0 flex-col md:px-5 md:first:pl-0">
                  <dt className="text-mute">{figure.name}</dt>
                  <dd className="mt-0.5"><span className="flow-root min-h-[1lh] text-2xl font-bold tabular-nums">{isPending ? <Wait className="w-16" /> : figure.value}</span><span className="block min-h-[1lh] text-sm text-mute">{figure.note}</span></dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="mb-4 grid items-start gap-4 md:grid-cols-2">
            <Sheet title="Money by service"><Bars rows={services(current)} total={sum(services(current))} isLoading={isPending} /></Sheet>
            <Sheet title="How people paid">
              {isPending ? <div className="sheet-pad"><Wait className="w-52" /></div> : paid.length ? <Bars rows={paid} total={sum(paid)} /> : <p className="sheet-pad text-mute">No paid invoices in this period.</p>}
            </Sheet>
          </div>

          <Sheet title="Today, week and month side by side">
            <table className="data-table is-cards">
              <thead><tr><th><span className="sr-only">Measure</span></th>{periods.map(period => <th key={period.key} className="num w-1/5">{period.label}</th>)}</tr></thead>
              <tbody>
                {compare.map(row => (
                  <tr key={row.name} className={cn('isTotal' in row && 'font-semibold')}>
                    <td className="max-md:font-semibold">{row.name}</td>
                    {row.values.map((value, index) => <td key={periods[index].key} data-label={periods[index].label} className="num max-md:text-left">{isPending ? <Wait className="ml-auto w-10 max-md:ml-0" /> : value}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        </>}
    </div>
  )
}
