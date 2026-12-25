import { useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { useSettled } from '../hooks/useSettled'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { toast } from 'react-toastify'
import { usePatients } from '../hooks/usePatients'
import {
  useLabCatalog,
  useComboCatalog,
  useLabQueue,
  useCreateLabResult,
  useOrderCombo,
  useUpdateLabResult,
  useLabResults,
  useLabResultsByDate,
  useDeleteLabResult,
} from '../hooks/useLabResults'
import { useCreateLISOrder, useLISStatus } from '../hooks/useLISIntegration'
import { useClinic } from '../hooks/useSettings'
import { useMe } from '../hooks/useUsers'
import { pendingLISOrder, completeLISOrder } from '../utils/lisOrderSubmission'
import { Icons } from '../components/Icons'
import { Empty, Field, Loading, LoadError, Modal, Notice, PageHead, RangeFlag, SearchBox, Sheet, ShowMore, Tabs } from '../components/ui'
import { rangeStatus } from '../utils/clinical'
import { cn } from '../utils/cn'
import { ageSex, fmtDate, fmtMoney, fmtShortDate, patientName, plural, utc } from '../utils/format'
import { finishedResult } from '../utils/labResults'
import { can, localDate } from '../utils/workflow'
import type { LabCatalogItem, LabComboCatalogItem, LabQueueResponseItem, LabResult, Patient } from '../types'

type View = 'queue' | 'results'
interface PendingGroup { patientId: number; patient?: Patient | null; tests: LabQueueResponseItem[] }

/** Unit and normal range come from the clinic's test list. An order that brought its own keeps them. */
function unitAndRange(result: LabResult, catalog?: LabCatalogItem[]) {
  const item = catalog?.find(test => test.id === result.catalog_id)
  return {
    unit: item?.unit || result.unit || '',
    reference_range: item && item.min_value !== null && item.max_value !== null ? `${item.min_value} - ${item.max_value}` : result.reference_range || '',
  }
}

/** Patients drawn at a time. */
const PAGE = 50

const pendingOrders = (queue?: LabQueueResponseItem[]) => queue?.filter(item => item.lab_result.status === 'Pending') ?? []
const patientFacts = (patient?: Patient | null) => patient ? [ageSex(patient), patient.opd_number || `ID ${patient.id}`].filter(Boolean).join(', ') : ''
const serverDetail = (error: unknown) => {
  const detail = isAxiosError(error) ? (error.response?.data as { detail?: unknown } | undefined)?.detail : undefined
  return typeof detail === 'string' ? detail : undefined
}

/* ─── Order a test ─── */

function OrderTests({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState('')
  const settledSearch = useSettled(search)
  const [limit, setLimit] = useState(6)
  const [patient, setPatient] = useState<Patient | null>(null)
  const [testSearch, setTestSearch] = useState('')
  const [sending, setSending] = useState<string | null>(null)
  const [ordered, setOrdered] = useState<string[]>([])
  const [problem, setProblem] = useState('')

  const patients = usePatients(settledSearch || undefined, { placeholderData: keepPreviousData })
  const catalog = useLabCatalog()
  const combos = useComboCatalog()
  const lisStatus = useLISStatus()
  const createLISOrder = useCreateLISOrder()
  const createLab = useCreateLabResult()
  const orderCombo = useOrderCombo()

  const isLisConfigured = !!lisStatus.data?.configured
  const isLisConnected = !!lisStatus.data?.connected

  const place = async (key: string, name: string, request: () => Promise<unknown>) => {
    setProblem('')
    setSending(key)
    try {
      await request()
    } catch (error) {
      setProblem(`${name} was not ordered. ${serverDetail(error) || 'Check the connection and try again.'}`)
      return false
    } finally {
      setSending(null)
    }
    setOrdered(current => [...current, key])
    toast.success(isLisConfigured ? `${name} sent to the laboratory` : `${name} ordered`)
    return true
  }

  const sendToLab = async (key: string, name: string, submissionKey: string, order: { patient_id: number; test_codes: string[]; package_codes?: string[]; notes: string }) => {
    let sourceId: string
    try { sourceId = pendingLISOrder(submissionKey) } catch {
      setProblem(`${name} was not ordered, because this browser does not let the app keep a record of the order. Allow this site to store data, then try again.`)
      return
    }
    // The same source id is used until the laboratory confirms, so trying again cannot order twice.
    if (await place(key, name, () => createLISOrder.mutateAsync({ ...order, source_id: sourceId }))) completeLISOrder(submissionKey)
  }

  const orderTest = async (test: LabCatalogItem) => {
    if (!patient) return
    const key = `test-${test.id}`
    if (!isLisConfigured) {
      await place(key, test.name, () => createLab.mutateAsync({ patient_id: patient.id, catalog_id: test.id, test_name: test.name, status: 'Pending' }))
      return
    }
    if (!isLisConnected) return setProblem(`${test.name} was not ordered. The laboratory system cannot be reached right now, try again later.`)
    if (!test.lis_code) return setProblem(`${test.name} was not ordered, because it has no code in the laboratory system.`)
    const submissionKey = JSON.stringify(['lis-pending', lisStatus.data?.connection_id || lisStatus.data?.host, patient.id, 'test', test.lis_code])
    await sendToLab(key, test.name, submissionKey, { patient_id: patient.id, test_codes: [test.lis_code], notes: 'Ordered from EMR Lab Dashboard' })
  }

  const orderPackage = async (combo: LabComboCatalogItem) => {
    if (!patient) return
    const key = `combo-${combo.id}`
    if (!isLisConfigured) {
      await place(key, combo.name, () => orderCombo.mutateAsync({ patient_id: patient.id, combo_id: combo.id }))
      return
    }
    if (!isLisConnected) return setProblem(`${combo.name} was not ordered. The laboratory system cannot be reached right now, try again later.`)
    if (!combo.lis_test_codes?.length) return setProblem(`${combo.name} was not ordered, because its tests have no codes in the laboratory system.`)
    const submissionKey = JSON.stringify(['lis-pending', lisStatus.data?.connection_id || lisStatus.data?.host, patient.id, 'combo', combo.lis_code, [...combo.lis_test_codes].sort()])
    await sendToLab(key, combo.name, submissionKey, { patient_id: patient.id, test_codes: combo.lis_test_codes, package_codes: combo.lis_code ? [combo.lis_code] : undefined, notes: `Combo order ${combo.name}` })
  }

  const wanted = testSearch.trim().toLowerCase()
  const packages = combos.data?.filter(combo => combo.name.toLowerCase().includes(wanted)) ?? []
  const tests = catalog.data?.filter(test => test.name.toLowerCase().includes(wanted)) ?? []
  const isListFailed = lisStatus.isError || catalog.isError || combos.isError
  const hasList = !!catalog.data && !!combos.data
  const isListLoading = catalog.isLoading || combos.isLoading || !hasList
  const reloadList = () => {
    if (lisStatus.isError) void lisStatus.refetch()
    else { void catalog.refetch(); void combos.refetch() }
  }

  const row = (key: string, name: string, facts: (string | false | null)[], order: () => void) => (
    <li key={key} className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name}</p>
        {facts.some(Boolean) && <p className="text-sm text-mute">{facts.filter(Boolean).join(', ')}</p>}
      </div>
      {ordered.includes(key) && <span className="status status-ok">{Icons.check}Ordered</span>}
      <button type="button" className={cn('btn btn-sm', ordered.includes(key) && 'btn-quiet')} disabled={sending !== null} onClick={order} aria-label={`Order ${name}${ordered.includes(key) ? ' again' : ''}`}>
        {!ordered.includes(key) && Icons.plus}{sending === key ? (isLisConfigured ? 'Sending…' : 'Ordering…') : ordered.includes(key) ? 'Order again' : 'Order'}
      </button>
    </li>
  )

  return (
    <Modal onClose={onClose} title="Order a test" size="lg" closeLabel="Close" footer={<>
      {ordered.length > 0 && <p className="mr-auto text-mute">{ordered.length} ordered for {patientName(patient)}</p>}
      <button type="button" className={cn('btn', ordered.length > 0 && 'btn-primary')} onClick={onClose}>{ordered.length ? 'Done' : 'Close'}</button>
    </>}>
      {isLisConfigured && !isLisConnected && <Notice tone="warn" title="The laboratory system cannot be reached" className="mb-4">Tests cannot be ordered until the connection is back.</Notice>}

      {!patient ? (
        <div className="min-h-72">
          <Field label="Who is it for?">
            <input type="search" data-autofocus className="input" autoComplete="off" placeholder="Name, phone or OPD number" value={search} onChange={event => { setSearch(event.target.value); setLimit(6) }} />
          </Field>
          {patients.isPending ? <Loading shape="list" rows={6} label="Loading patients…" className="mt-2" />
            : !patients.data ? <LoadError what="the patients" onRetry={() => void patients.refetch()} className="mx-0 mt-4" />
            : patients.data.length === 0 ? <p className="py-4 text-mute">{settledSearch ? 'No patient matches.' : 'No patients are registered yet.'}</p>
            : <ul className={cn('mt-2 divide-y divide-line', patients.isPlaceholderData && 'is-updating')} aria-busy={patients.isPlaceholderData}>
                {patients.data.slice(0, limit).map(item => (
                  <li key={item.id}>
                    <button type="button" className="w-full rounded-md px-2.5 py-2.5 text-left hover:bg-pen-tint" onClick={() => { setPatient(item); setOrdered([]); setProblem('') }}>
                      <span className="block font-semibold">{patientName(item)}</span>
                      <span className="block text-sm text-mute">{[patientFacts(item), item.contact_number].filter(Boolean).join(', ')}</span>
                    </button>
                  </li>
                ))}
              </ul>}
          {(patients.data?.length ?? 0) > limit && <button type="button" className="btn btn-quiet mt-1" onClick={() => setLimit(limit + 20)}>Show more, {patients.data!.length - limit} left</button>}
        </div>
      ) : (
        <div className="min-h-72">
          <div className="mb-4 flex items-center gap-3 rounded-[7px] bg-well px-3.5 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-semibold">{patientName(patient)}</p><p className="text-sm text-mute">{patientFacts(patient)}</p></div>
            <button type="button" className="btn btn-quiet btn-sm" disabled={sending !== null} onClick={() => { setPatient(null); setOrdered([]); setProblem('') }}>Change patient</button>
          </div>
          {problem && <Notice tone="alert" role="alert" className="mb-4">{problem}</Notice>}
          {isListFailed && <LoadError what={hasList ? 'the latest list of tests, so this one may be out of date' : 'the list of tests'} onRetry={reloadList} className="mx-0" />}
          {(hasList || !isListFailed) && <>
              <Field label="Test or package">
                <input type="search" autoFocus autoComplete="off" className="input" placeholder="Type part of the name" value={testSearch} onChange={event => setTestSearch(event.target.value)} />
              </Field>
              {isListLoading ? <Loading rows={6} label="Loading the list of tests…" className="px-0 pt-6" /> : <>
              {packages.length > 0 && <section aria-label="Packages" className="mt-4"><h3 className="text-mute">Packages</h3>
                <ul className="divide-y divide-line">{packages.map(combo => row(`combo-${combo.id}`, combo.name, [plural((isLisConfigured ? combo.lis_test_codes : combo.test_ids)?.length ?? 0, 'test'), !isLisConfigured && combo.description, combo.price > 0 && fmtMoney(combo.price)], () => void orderPackage(combo)))}</ul></section>}
              {tests.length > 0 && <section aria-label="Tests" className="mt-4"><h3 className="text-mute">Tests</h3>
                <ul className="divide-y divide-line">{tests.map(test => row(`test-${test.id}`, test.name, [test.price > 0 && fmtMoney(test.price)], () => void orderTest(test)))}</ul></section>}
              {!packages.length && !tests.length && <p className="py-4 text-mute">{wanted ? 'No test matches.' : 'No tests are set up yet. Add them in Settings.'}</p>}
              </>}
          </>}
        </div>
      )}
    </Modal>
  )
}

/* ─── Enter results ─── */

/** Stays mounted behind the other tab, so typed results are never lost. */
function PendingResults({ isActive, queue, canWrite, isAdmin }: { isActive: boolean; queue: ReturnType<typeof useLabQueue>; canWrite: boolean; isAdmin: boolean }) {
  const queryClient = useQueryClient()
  // Needed here for the units and normal ranges.
  const catalog = useLabCatalog(undefined, { enabled: isActive })
  const lisStatus = useLISStatus()
  const updateLab = useUpdateLabResult()
  const deleteLab = useDeleteLabResult()

  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  // On a phone the patients and the form take turns.
  const [writingId, setWritingId] = useState<number | null>(null)
  const isWriting = writingId !== null
  const [values, setValues] = useState<Record<number, string>>({})
  const [notSaved, setNotSaved] = useState<number[]>([])
  const [saving, setSaving] = useState<{ group: PendingGroup; current: number; total: number } | null>(null)
  const [deleting, setDeleting] = useState<LabQueueResponseItem | null>(null)
  const form = useRef<HTMLFormElement>(null)

  const [shown, setShown] = useState(PAGE)

  const groups = useMemo(() => [...pendingOrders(queue.data).reduce((map, item) => {
    const patientId = item.patient?.id ?? item.lab_result.patient_id
    const group = map.get(patientId) ?? { patientId, patient: item.patient, tests: [] }
    group.tests.push(item)
    return map.set(patientId, group)
  }, new Map<number, PendingGroup>()).values()], [queue.data])
  const nameOf = (group: PendingGroup) => patientName(group.patient, `Patient ${group.patientId}`)
  const wanted = search.trim().toLowerCase()
  const visible = groups.filter(group => !wanted || [nameOf(group), group.patient?.opd_number, group.patient?.contact_number, ...group.tests.map(test => test.lab_result.test_name)].filter(Boolean).join(' ').toLowerCase().includes(wanted))
  const typed = (tests: LabQueueResponseItem[]) => tests.filter(test => values[test.lab_result.id]?.trim())

  // While results are being saved the form stays as it is. Otherwise its rows would drop out one by one.
  const isSaving = saving?.group.patientId === openId
  const open = isSaving ? saving?.group : groups.find(group => group.patientId === openId)
  if (openId === null && groups.length) setOpenId(groups[0].patientId)

  const isRangeLoading = catalog.isLoading
  const isListFailed = lisStatus.isError || catalog.isError

  const save = async (event: FormEvent, group: PendingGroup) => {
    event.preventDefault()
    const filled = typed(group.tests)
    if (!filled.length || saving) return
    setNotSaved([])
    setSaving({ group, current: 0, total: filled.length })
    const failed: number[] = [], saved: number[] = []
    for (const [index, { lab_result: result }] of filled.entries()) {
      try {
        await updateLab.mutateAsync({
          id: result.id,
          data: finishedResult(result, { result_value: values[result.id].trim(), ...unitAndRange(result, catalog.data) }),
        })
        saved.push(result.id)
      } catch {
        failed.push(result.id)
      }
      setSaving({ group, current: index + 1, total: filled.length })
    }
    void queryClient.invalidateQueries({ queryKey: ['labResultsByDate'] })
    // What is saved leaves the list now, all at once. A list that was asked for earlier must not bring it back.
    await queryClient.cancelQueries({ queryKey: ['labQueue'] })
    queryClient.setQueriesData<LabQueueResponseItem[]>({ queryKey: ['labQueue'] }, items => items?.filter(item => !saved.includes(item.lab_result.id)))
    void queryClient.invalidateQueries({ queryKey: ['labQueue'] })
    setValues(current => Object.fromEntries(Object.entries(current).filter(([id]) => !saved.includes(Number(id)))))
    setSaving(null)
    setNotSaved(failed)
    const done = saved.length
    if (done) toast.success(`${plural(done, 'result')} saved for ${nameOf(group)}`)
    // All of this patient's tests are in: go on with the next patient, unless someone else was opened meanwhile.
    if (done === group.tests.length) {
      setOpenId(current => current === group.patientId ? visible.find(other => other.patientId !== group.patientId)?.patientId ?? null : current)
      setWritingId(current => current === group.patientId ? null : current)
    }
  }

  // Enter goes to the next field, and only the button saves: a saved result goes to the patient.
  const onResultKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    const stops = [...event.currentTarget.form!.querySelectorAll<HTMLElement>('[data-result], [type="submit"]:not(:disabled)')]
    stops[stops.indexOf(event.currentTarget) + 1]?.focus()
  }

  const choose = (patientId: number) => {
    setOpenId(patientId)
    setWritingId(patientId)
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[data-result]')?.focus())
  }

  if (!isActive) return null
  if (queue.isPending) return <Loading shape="split" rows={6} label="Loading the orders…" />
  if (!queue.data) return <LoadError what="the lab orders" onRetry={() => void queue.refetch()} className="mt-5" />

  return (
    <>
      {queue.isError && <LoadError what="the latest orders, so this list may be out of date" onRetry={() => void queue.refetch()} className="mt-3 mb-3 flex-none" />}
      {!groups.length ? <Empty title="No tests are waiting for a result" sub="A test appears here as soon as it is ordered." /> : (
        <div className="grid min-h-0 flex-1 divide-line md:grid-cols-[minmax(250px,330px)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:divide-x">
          <div className={cn('min-w-0 md:overflow-y-auto', isWriting && 'max-md:hidden')}>
            <SearchBox value={search} onChange={value => { setSearch(value); setShown(PAGE) }} label="Find by patient, OPD number, phone or test" placeholder="Patient or test" className="m-3" />
            <ul aria-label="Patients with tests waiting for a result" className="divide-y divide-line">
              {visible.slice(0, shown).map(group => {
                const isOpen = group.patientId === open?.patientId
                const started = saving?.group.patientId === group.patientId ? 0 : typed(group.tests).length
                return (
                  <li key={group.patientId}>
                    <button type="button" aria-current={isOpen ? 'true' : undefined} onClick={() => choose(group.patientId)}
                      className={cn('w-full px-5 py-3 text-left focus-visible:-outline-offset-2 max-md:px-4', isOpen ? 'md:bg-pen-tint' : 'hover:bg-well')}>
                      <span className="flex justify-between gap-3"><span className="min-w-0 truncate font-semibold">{nameOf(group)}</span><span className="flex-none text-sm text-mute tabular-nums">{fmtShortDate(group.tests[0].lab_result.ordered_date)}</span></span>
                      <span className="block truncate text-sm text-mute">{group.tests.map(test => test.lab_result.test_name).join(', ')}</span>
                      {started > 0 && <span className="block text-sm text-warn">{plural(started, 'result')} typed, not saved</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            <ShowMore shown={shown} total={visible.length} step={PAGE} onMore={() => setShown(shown + PAGE)} />
            {!visible.length && <Empty title="No order matches" action={<button type="button" className="btn" onClick={() => setSearch('')}>Show all orders</button>} />}
          </div>

          {open ? (
            <form key={open.patientId} ref={form} aria-label={`Results for ${nameOf(open)}`} onSubmit={event => void save(event, open)} className={cn('min-w-0 md:overflow-y-auto', !isWriting && 'max-md:hidden')}>
              <button type="button" className="btn btn-quiet m-2 md:hidden" onClick={() => setWritingId(null)}>{Icons.chevronLeft}All patients</button>
              <header className="px-5 pt-5 pb-3 max-md:px-4 max-md:pt-1">
                <h2 className="text-xl"><Link to={`/patients/${open.patientId}`} className="link link-ink !font-bold">{nameOf(open)}</Link></h2>
                <p className="text-mute">{[patientFacts(open.patient), `${plural(open.tests.length, 'test')} waiting for a result`].filter(Boolean).join(', ')}</p>
              </header>
              {isListFailed && canWrite && <LoadError what="units and normal ranges. Results saved now may be kept without them" onRetry={() => void (lisStatus.isError ? lisStatus.refetch() : catalog.refetch())} />}

              <table className="data-table is-cards">
                <thead><tr><th>Test</th><th>Result</th><th>Normal</th><th className="md:max-lg:hidden">Ordered</th>{isAdmin && <th><span className="sr-only">Actions</span></th>}</tr></thead>
                <tbody>
                  {open.tests.map(test => {
                    const { id, test_name, ordered_date } = test.lab_result
                    const { unit, reference_range } = unitAndRange(test.lab_result, catalog.data)
                    const value = values[id] ?? ''
                    return (
                      <tr key={id}>
                        <td className="font-semibold">{test_name}{/* A tablet has no room for the date column. */}<span className="hidden text-sm font-normal text-mute tabular-nums md:max-lg:block">{fmtDate(utc(ordered_date))}</span></td>
                        <td className="max-md:mt-1">
                          {canWrite ? (
                            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <input data-result className="input w-36 text-lg font-semibold tabular-nums max-md:w-40 md:max-lg:w-28" autoComplete="off" aria-label={`Result for ${test_name}`} aria-describedby={`normal-${id}`} aria-invalid={notSaved.includes(id) || undefined}
                                disabled={isSaving} value={value} onChange={event => setValues(current => ({ ...current, [id]: event.target.value }))} onKeyDown={onResultKey} />
                              {unit && <span className="text-mute">{unit}</span>}
                              <span aria-live="polite"><RangeFlag status={rangeStatus(value, reference_range)} /></span>
                            </span>
                          ) : <span className="text-mute">Waiting for a result</span>}
                          {notSaved.includes(id) && <p role="alert" className="field-error">Not saved. What you typed is still here, try again.</p>}
                        </td>
                        <td data-label="Normal" id={`normal-${id}`} className="tabular-nums">{reference_range ? <>{reference_range}{unit && <span className="text-mute"> {unit}</span>}</> : <span className="text-mute">{isRangeLoading ? <><span className="sr-only">Loading…</span><span aria-hidden="true" className="skeleton h-3.5 w-20" /></> : isListFailed ? 'Not loaded' : 'No range set'}</span>}</td>
                        <td data-label="Ordered" className="text-mute tabular-nums md:max-lg:hidden">{fmtDate(utc(ordered_date))}</td>
                        {isAdmin && <td className="card-side text-right"><button type="button" className="x-btn ml-auto" aria-label={`Delete the order for ${test_name}`} data-tip="Delete this order" onClick={() => setDeleting(test)}>{Icons.trash}</button></td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {canWrite && (
                <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-b-[10px] border-t border-line bg-sheet px-5 py-3.5 max-md:px-4">
                  <p role="status" className="text-mute">{isSaving && saving ? `Saving ${Math.min(saving.current + 1, saving.total)} of ${saving.total}…` : typed(open.tests).length < open.tests.length ? 'Leave a test empty if its result is not ready.' : ''}</p>
                  <button type="submit" className="btn btn-primary max-md:flex-1" disabled={!typed(open.tests).length || !!saving || isRangeLoading}>{Icons.check}{typed(open.tests).length ? `Save ${plural(typed(open.tests).length, 'result')}` : 'Save results'}</button>
                </footer>
              )}
            </form>
          ) : (
            <div className={cn('p-5', !isWriting && 'max-md:hidden')}>
              <p className="text-mute">Nothing is waiting for this patient any more. Choose another one.</p>
              <button type="button" className="btn mt-3 md:hidden" onClick={() => setWritingId(null)}>{Icons.chevronLeft}All patients</button>
            </div>
          )}
        </div>
      )}

      <Modal open={!!deleting} onClose={() => { setDeleting(null); deleteLab.reset() }} size="sm" title="Delete this order?" footer={<>
        <button type="button" className="btn" onClick={() => { setDeleting(null); deleteLab.reset() }}>Keep it</button>
        <button type="button" className="btn btn-danger" disabled={deleteLab.isPending} onClick={() => deleting && deleteLab.mutate(deleting.lab_result.id, { onSuccess: () => { setDeleting(null); toast.success('Order deleted') } })}>{Icons.trash}Delete order</button>
      </>}>
        <p>{deleting?.lab_result.test_name} for {patientName(deleting?.patient)}, ordered {fmtDate(utc(deleting?.lab_result.ordered_date))}. This cannot be undone.</p>
        {deleteLab.isError && <Notice tone="alert" role="alert" className="mt-4">The order was not deleted. Try again.</Notice>}
      </Modal>
    </>
  )
}

/* ─── Finished results, ready to print ─── */

function FinishedResults({ isActive }: { isActive: boolean }) {
  const { data: clinic } = useClinic()
  const [search, setSearch] = useState('')
  const settledSearch = useSettled(search)
  const [patient, setPatient] = useState<Patient | null>(null)
  const [date, setDate] = useState(new Date().toISOString().split('T')[0])
  const [printingId, setPrintingId] = useState<number | null>(null)

  const patients = usePatients(settledSearch, { enabled: isActive && !!settledSearch, placeholderData: keepPreviousData })
  const ofPatient = useLabResults(patient?.id, { enabled: isActive })
  const ofDate = useLabResultsByDate(!patient && date ? date : undefined, { enabled: isActive })
  const source = patient ? ofPatient : ofDate

  const results: LabResult[] = patient
    ? ofPatient.data?.filter(result => result.status === 'Completed') ?? []
    : ofDate.data?.filter(item => item.lab_result.status === 'Completed').map(item => ({ ...item.lab_result, patient: item.patient })) ?? []

  const reports = [...results.reduce((map, result) => {
    const id = result.patient_id || result.patient?.id
    if (!id) return map
    const report = map.get(id) ?? { id, patient: patient ?? result.patient, days: new Map<string, LabResult[]>() }
    const day = localDate(new Date(utc(result.result_date || result.ordered_date)))
    report.days.set(day, [...(report.days.get(day) ?? []), result])
    return map.set(id, report)
  }, new Map<number, { id: number; patient?: Patient | null; days: Map<string, LabResult[]> }>()).values()]

  const print = (id: number) => {
    setPrintingId(id)
    setTimeout(() => {
      window.print()
      setPrintingId(null)
    }, 100)
  }

  if (!isActive) return null

  const isSearching = search.length > 0 && !patient
  const contacts = [clinic?.phone && `Phone: ${clinic.phone}`, clinic?.whatsapp && `WhatsApp: ${clinic.whatsapp}`, clinic?.support_email && `Email: ${clinic.support_email}`, clinic?.website && `Website: ${clinic.website}`].filter(Boolean)

  return (
    <>
      <div className="flex flex-wrap items-end gap-3 px-5 py-4 max-md:px-4 print:hidden">
        {patient ? <p className="chip">{patientName(patient)}<button type="button" className="x-btn" aria-label={`Stop showing only ${patientName(patient)}`} onClick={() => setPatient(null)}>{Icons.x}</button></p> : <>
          <Field label="Results from" className="max-md:w-full"><input type="date" className="input md:w-44" value={date} onChange={event => setDate(event.target.value)} /></Field>
          <div className="relative min-w-0 flex-1 md:max-w-sm">
            <SearchBox value={search} onChange={setSearch} label="Or all results of one patient" placeholder="Or all results of one patient" />
            {isSearching && (
              <div className="menu inset-x-0 top-full mt-1 max-h-72 overflow-y-auto">
                {patients.isPending ? <Loading rows={4} label="Looking for patients…" className="px-2.5 py-2" />
                  : !patients.data ? <LoadError what="the patients" onRetry={() => void patients.refetch()} className="mx-0 mb-0" />
                  : patients.data.length === 0 ? <p className="px-2.5 py-2 text-mute">No patient matches.</p>
                  : patients.data.slice(0, 10).map(item => (
                    <button key={item.id} type="button" className={cn('menu-item', patients.isPlaceholderData && 'is-updating')} onClick={() => { setPatient(item); setSearch('') }}>
                      <span className="min-w-0"><span className="block truncate font-medium">{patientName(item)}</span><span className="block truncate text-sm text-mute">{patientFacts(item)}</span></span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </>}
      </div>

      {!patient && !date ? <Empty title="Choose a date or a patient" className="print:hidden" />
        : source.isPending ? <Loading shape="table" rows={5} label="Loading the results…" className="print:hidden" />
        : !source.data ? <LoadError what="the results" onRetry={() => void source.refetch()} className="print:hidden" />
        : <>
          {source.isError && <LoadError what="the latest results, so this list may be out of date" onRetry={() => void source.refetch()} className="print:hidden" />}
          {!reports.length && <Empty className="print:hidden" title={patient ? 'No finished results for this patient' : `No finished results on ${fmtDate(date)}`} sub="Tests that still wait for a result are in the other tab." />}
          {reports.map(report => (
            <section key={report.id} aria-label={`Results of ${patientName(report.patient)}`} className={cn('border-t border-line pb-3 print:border-0 print:pb-0', printingId === report.id && 'print-area', printingId && printingId !== report.id && 'print:hidden')}>
              <div className="mb-6 hidden border-b-2 border-ink pb-4 print:block">
                <div className="flex items-start">
                  <img src={clinic?.logo_path ? `/api/${clinic.logo_path.replace(/\\/g, '/')}` : '/logo.png'} alt="Logo" className="mr-5 size-20 flex-none object-contain" />
                  <div className="flex-1 text-center">
                    <p className="text-2xl font-bold">{clinic?.name || 'Laboratory'}</p>
                    {clinic?.address && <p className="mt-1 text-mute">{clinic.address}</p>}
                  </div>
                  <div className="w-20 flex-none" />
                </div>
                <p className="mt-4 text-center text-lg font-bold">Laboratory report</p>
              </div>

              <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-1 max-md:px-4 print:px-0">
                <div className="min-w-0">
                  <h2 className="text-xl"><Link to={`/patients/${report.id}`} className="link link-ink !font-bold">{patientName(report.patient, `Patient ${report.id}`)}</Link></h2>
                  <p className="text-mute">{patientFacts(report.patient)}</p>
                </div>
                <button type="button" className="btn print:hidden" onClick={() => print(report.id)} aria-label={`Print the report of ${patientName(report.patient)}`}>{Icons.print}Print report</button>
              </header>

              {[...report.days].sort(([a], [b]) => b.localeCompare(a)).map(([day, tests]) => (
                <div key={day} className="pt-2 pb-2">
                  <h3 className="px-5 max-md:px-4 print:px-0">Results from {fmtDate(day)}</h3>
                  <table className="data-table print:[&_:is(th,td):first-child]:pl-0">
                    <thead><tr><th className="w-2/5">Test</th><th>Result</th><th>Normal</th></tr></thead>
                    <tbody>
                      {tests.map(result => (
                        <tr key={result.id} className="break-inside-avoid">
                          <td>{result.test_name}</td>
                          <td><span className="flex flex-wrap items-center gap-x-2.5"><span className="font-semibold tabular-nums">{result.result_value || <span className="font-normal text-mute">Not recorded</span>}{result.unit && <span className="font-normal text-mute"> {result.unit}</span>}</span><RangeFlag status={rangeStatus(result.result_value, result.reference_range)} /></span></td>
                          <td className="text-mute tabular-nums">{result.reference_range || 'No range set'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

              {contacts.length > 0 && <p className="mt-12 hidden border-t border-line-strong pt-4 text-center text-xs text-mute print:block">{contacts.join(', ')}</p>}
            </section>
          ))}
        </>}
    </>
  )
}

export default function LabDashboardPage() {
  const { data: me } = useMe()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<View>('queue')
  const queue = useLabQueue('Pending', { enabled: view === 'queue' })
  const waiting = queue.data ? pendingOrders(queue.data).length : null

  // The same permissions the API asks for.
  const canWrite = can(me, 'manage_clinical')
  const canOrder = canWrite && can(me, 'view_patients')
  const isAdmin = me?.role?.name?.toLowerCase() === 'admin'
  const isOrdering = params.get('action') === 'new'
  const setOrdering = (on: boolean) => setParams(current => {
    const next = new URLSearchParams(current)
    if (on) next.set('action', 'new')
    else next.delete('action')
    return next
  }, { replace: true })

  return (
    <div className={cn('page', view === 'queue' && 'md:flex md:h-full md:flex-col')}>
      <div className="print:hidden">
        <PageHead title="Labs" sub={waiting === null ? ' ' : waiting ? `${plural(waiting, 'test')} waiting for a result` : 'No tests are waiting for a result'}>
          {canOrder && <button type="button" className="btn btn-primary" onClick={() => setOrdering(true)}>{Icons.flask}Order a test</button>}
        </PageHead>
      </div>
      {isOrdering && me && !canOrder && <Notice tone="warn" role="alert" className="mb-4">You do not have permission to order tests.</Notice>}

      <Sheet label="Lab tests" className={cn(view === 'queue' && 'md:flex md:min-h-[440px] md:flex-1 md:flex-col')}>
        <Tabs kind="view" label="Lab lists" className="flex-none print:hidden" value={view} onChange={setView} items={[
          { key: 'queue', label: 'Waiting for a result', count: waiting },
          { key: 'results', label: 'Finished results' },
        ]} />
        <PendingResults isActive={view === 'queue'} queue={queue} canWrite={canWrite} isAdmin={isAdmin} />
        <FinishedResults isActive={view === 'results'} />
      </Sheet>

      {isOrdering && canOrder && <OrderTests onClose={() => setOrdering(false)} />}
    </div>
  )
}
