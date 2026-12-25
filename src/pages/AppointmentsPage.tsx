import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, PointerEvent, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import type { Id } from 'react-toastify'
import { isAxiosError } from 'axios'
import i18next from 'i18next'
import { getAppointments } from '../api/appointments'
import {
  useAppointments,
  useAppointment,
  useCreateAppointment,
  useMoveAppointment,
  useUpdateAppointment,
  useUpdateAppointmentStatus,
  useDeleteAppointment,
  useAppointmentStatuses,
  useAppointmentTypes,
} from '../hooks/useAppointments'
import { usePatient, usePatients, useCreatePatient } from '../hooks/usePatients'
import { useDragAndDrop } from '../hooks/useDragAndDrop'
import { useDoctors, useMe } from '../hooks/useUsers'
import { useSettings } from '../hooks/useSettings'
import { useClinicClosures, closureReason } from '../hooks/useClinicClosures'
import type { ClinicClosures } from '../hooks/useClinicClosures'
import { isPaid, useBillDesk } from '../hooks/useBillDesk'
import type { BillDesk } from '../hooks/useBillDesk'
import { BillAction, BillSign } from '../components/BillAction'
import { Empty, Field, Loading, LoadError, Modal, Notice, PageHead, Segment, VisitStatus } from '../components/ui'
import { Icons } from '../components/Icons'
import { atFrontDesk, can, consultationPath, localDate, worklistStage } from '../utils/workflow'
import { ageSex, fmtDate, fmtDay, fmtMoney, fmtShortDate, patientName, personName } from '../utils/format'
import { cn } from '../utils/cn'
import { errorText } from '../utils/errors'
import type { Appointment, AppointmentInput, AppointmentMove, AppointmentStatusConfig, AppointmentType, Patient, User } from '../types'

// ─── Dates and times ──────────────────────────────────────────────────────────

type CalendarView = 'day' | 'week' | 'month'

/** The API sends at most this many appointments per request, earliest first. */
const API_LIMIT = 500

const midnight = (day: string) => new Date(`${day}T00:00:00`)
const twoDigits = (value: number) => String(value).padStart(2, '0')
/** 10:30, the same in every language, so it can be compared and sent. */
const clock = (value: string | Date) => {
  const date = new Date(value)
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
}
const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}
const dayOf = (row: Appointment) => localDate(new Date(row.appointment_time))
const inWords = (day: string, options: Intl.DateTimeFormatOptions) =>
  midnight(day).toLocaleDateString(i18next.language?.startsWith('kn') ? 'kn-IN-u-nu-latn' : 'en-GB', options)

function generateTimeSlots(start?: string, end?: string, duration?: string): string[] {
  const step = parseInt(duration ?? '', 10)
  if (!start || !end || !(step > 0)) return []
  const slots: string[] = []
  for (let at = minutesOf(start); at <= minutesOf(end); at += step) slots.push(`${twoDigits(Math.floor(at / 60))}:${twoDigits(at % 60)}`)
  return slots
}

/** `count` days in a row, starting on the Monday on or before `from`. */
function daysFromMonday(from: Date, count: number) {
  const monday = from.getDate() - (from.getDay() + 6) % 7
  return Array.from({ length: count }, (_, index) => localDate(new Date(from.getFullYear(), from.getMonth(), monday + index)))
}

function getMonthDays(day: string) {
  const base = midnight(day)
  const first = new Date(base.getFullYear(), base.getMonth(), 1)
  const length = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate()
  return daysFromMonday(first, Math.max(5, Math.ceil(((first.getDay() + 6) % 7 + length) / 7)) * 7)
}

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

// ─── What an appointment looks like ───────────────────────────────────────────

/** Once an appointment has one of these it can no longer be changed. */
const FINAL = ['No Show', 'Completed', 'Cancelled']

const stageOf = worklistStage
const TONE: Record<ReturnType<typeof stageOf>, string> = {
  scheduled: 'border-line-strong bg-well',
  waiting: 'border-ink bg-well',
  consulting: 'border-pen-fill bg-pen-tint',
  finished: 'border-line bg-sheet text-mute',
}
const isMissed = (row: Appointment) => row.status === 'Cancelled' || row.status === 'No Show'
const doctorName = (doctor?: Pick<User, 'username'> | null) => doctor?.username ? `Dr. ${personName(doctor.username)}` : 'Doctor not known'

const facts = (row: Appointment, withDoctor = false) => {
  const type = row.appointment_type?.name
  return [
    row.token_number && `Token ${row.token_number}`, ageSex(row.patient), type,
    row.status === 'Arrived' && !type?.toLowerCase().includes('walk') && 'Walk-in',
    withDoctor && doctorName(row.doctor),
  ].filter(Boolean).join(', ')
}

const problem = (error: unknown, fallback: string) => {
  const detail = isAxiosError(error) ? error.response?.data?.detail : null
  return typeof detail === 'string' ? detail : fallback
}

/** Everything a block on the calendar needs to know about the person at the desk. */
interface Desk {
  now: Date
  canBook: boolean
  manages: boolean
  clinical: boolean
  bills: BillDesk
  open: (id: number) => void
  checkIn: (row: Appointment) => void
  failed: { id: number; message: string } | null
}

const canCheckIn = (row: Appointment, desk: Desk) => desk.manages && stageOf(row) === 'scheduled' && dayOf(row) === localDate(desk.now)
/** The notes belong to the doctor who began them, so the patient stays there. */
const hasStarted = (row: Appointment) => !!row.encounter_id || stageOf(row) === 'consulting'
const isOver = (row: Appointment) => stageOf(row) === 'finished' || row.encounter_status === 'Completed'

/** How far the visit has got, and how long someone has been kept waiting. */
function Progress({ row, now }: { row: Appointment; now: Date }) {
  const past = Math.floor((+now - +new Date(row.appointment_time)) / 60_000)
  const isLate = stageOf(row) === 'waiting' && dayOf(row) === localDate(now) && past >= 5
  return (
    <span className="text-sm">
      <VisitStatus status={row.status} />
      {isLate && <span className="block text-warn">{past < 60 ? `${past} min` : `${Math.floor(past / 60)} h ${past % 60} min`} {row.status === 'Arrived' ? 'since arriving' : 'past slot'}</span>}
    </span>
  )
}

/** The name opens the appointment; its click area covers the whole block. */
function NameButton({ row, desk }: { row: Appointment; desk: Desk }) {
  return (
    <button type="button" onClick={() => desk.open(row.id)} className={cn('link link-ink max-w-full truncate after:absolute after:inset-0', isOver(row) && 'font-normal !text-mute', isMissed(row) && 'line-through')}>
      {patientName(row.patient, `Patient ${row.patient_id}`)}
    </button>
  )
}

/** At most two: the next step for the patient, and the money. */
function BlockActions({ row, desk, narrow }: { row: Appointment; desk: Desk; narrow?: boolean }) {
  const name = patientName(row.patient, `Patient ${row.patient_id}`)
  const bill = narrow ? desk.bills.billOf(row) : undefined
  const checkIn = canCheckIn(row, desk)
  const start = !narrow && desk.clinical && !checkIn && !isOver(row) && (stageOf(row) !== 'scheduled' || dayOf(row) === localDate(desk.now))
  return (
    <>
      <span data-no-drag className={cn('relative z-[2] flex flex-wrap items-center gap-1.5', narrow ? 'empty:hidden' : 'max-md:empty:hidden md:min-w-52 md:justify-end')}>
        {bill && !isPaid(bill) && <BillSign bill={bill} />}
        {checkIn && <button type="button" onClick={() => desk.checkIn(row)} className="btn btn-sm" aria-label={`Check in ${name}`}>{Icons.userCheck}Check in</button>}
        {start && <Link to={consultationPath(row)} className="btn btn-sm" aria-label={`${row.encounter_id ? 'Resume' : 'Start'} consultation for ${name}`}>{Icons.stethoscope}{row.encounter_id ? 'Resume' : 'Start'}</Link>}
        {!narrow && <BillAction row={row} desk={desk.bills} quiet />}
      </span>
      {desk.failed?.id === row.id && <p role="alert" className="basis-full text-sm text-alert">{desk.failed.message}</p>}
    </>
  )
}

function DayBlock({ row, desk, slot, narrow, isLifted, onPickUp }: {
  row: Appointment; desk: Desk; slot: string; narrow: boolean
  isLifted?: boolean; onPickUp?: (press: PointerEvent<HTMLElement>) => void
}) {
  const time = clock(row.appointment_time)
  return (
    <div onPointerDown={onPickUp} className={cn('relative z-[1] flex flex-wrap items-center gap-x-5 gap-y-1 rounded-md border-l-[3px] py-1.5 pr-2 pl-2.5', TONE[stageOf(row)], onPickUp && 'select-none pl-7 [-webkit-touch-callout:none]', isLifted && 'opacity-40')}>
      {onPickUp && <span aria-hidden="true" data-tip="Drag to another doctor or time" className="absolute inset-y-0 left-0 z-[2] grid w-7 cursor-grab place-items-center text-mute hover:text-pen">{Icons.grip}</span>}
      <div className="min-w-0 flex-1 basis-32">
        <p className="flex min-w-0 items-baseline gap-2">{time !== slot && <span className="font-medium tabular-nums">{time}</span>}<NameButton row={row} desk={desk} /></p>
        <p className="truncate text-sm text-mute">{facts(row)}</p>
      </div>
      {!narrow ? <div className="w-36"><Progress row={row} now={desk.now} /></div> : stageOf(row) !== 'scheduled' && <Progress row={row} now={desk.now} />}
      <BlockActions row={row} desk={desk} narrow={narrow} />
    </div>
  )
}

function WeekBlock({ row, desk, slot, withDoctor }: { row: Appointment; desk: Desk; slot: string; withDoctor: boolean }) {
  const time = clock(row.appointment_time), name = patientName(row.patient, `Patient ${row.patient_id}`), stage = stageOf(row)
  return (
    <button type="button" onClick={() => desk.open(row.id)} title={`${time} ${name}, ${facts(row, true)}`} className={cn('relative z-[1] block w-full min-w-0 rounded-md border-l-[3px] px-1.5 py-1 text-left text-sm hover:bg-pen-tint', TONE[stage])}>
      <span className="sr-only">{time} </span>
      <span className={cn('block truncate', stage !== 'finished' && 'font-medium', isMissed(row) && 'line-through')}>{time !== slot && <span aria-hidden="true" className="tabular-nums">{time} </span>}{name}</span>
      {withDoctor && <span className="block truncate text-mute">{doctorName(row.doctor)}</span>}
      {stage !== 'scheduled' && <span className="block truncate [&_.status]:text-sm"><VisitStatus status={row.status} /></span>}
    </button>
  )
}

// ─── Day and week: times down the side, a doctor or a day per column ──────────

interface Column {
  key: string
  date: string
  doctorId?: number
  /** For "Book 10:30, …" */
  name: string
  head: ReactNode
  closed: string | null
  /** This doctor can be given more patients. */
  takes?: boolean
  rows: Appointment[]
}

function TimeGrid({ label, columns, slots, minutes, week, withDoctor = false, isLoading, desk, onBook, onMove }: {
  label: string; isLoading?: boolean; columns: Column[]; slots: string[]; minutes: number; week?: boolean; withDoctor?: boolean; desk: Desk
  onBook: (date: string, time: string, doctorId?: number) => void
  /** Without it nothing can be dragged. */
  onMove?: (row: Appointment, to: AppointmentMove) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const nowRow = useRef<HTMLTableRowElement>(null)
  const today = localDate(desk.now), nowTime = clock(desk.now)
  const single = columns.length === 1

  // A walk-in at 10:17 belongs in the 10:00 row. Outside opening hours a time gets its own row.
  const slotOf = (time: string) => {
    const slot = slots.filter(start => start <= time).at(-1)
    return slot && minutesOf(time) < minutesOf(slot) + minutes ? slot : time
  }
  const times = [...new Set([...slots, ...columns.flatMap(column => column.rows.map(row => slotOf(clock(row.appointment_time))))])].sort()
  const cellOf = (column: Column, time: string) => `${column.key}|${time}`
  /** Where a dragged patient would go. Nothing for the place they are in already. */
  const destination = (row: Appointment, cell: string | null) => {
    const time = cell?.split('|')[1], column = columns.find(item => time && cellOf(item, time) === cell)
    if (!time || !column?.doctorId) return null
    const isSameDoctor = column.doctorId === row.doctor_id, isSameTime = time === slotOf(clock(row.appointment_time))
    return isSameDoctor && isSameTime ? null : {
      name: column.name, time: isSameTime ? clock(row.appointment_time) : time,
      others: column.rows.filter(other => other.id !== row.id && !isMissed(other) && slotOf(clock(other.appointment_time)) === time).length,
      to: { ...(!isSameDoctor && { doctor_id: column.doctorId }), ...(!isSameTime && { appointment_time: `${column.date}T${time}:00` }) },
    }
  }
  const { drag, label: dragLabel, pickUp } = useDragAndDrop<Appointment>(scroller, (row, cell) => {
    const place = destination(row, cell)
    if (place) onMove?.(row, place.to)
  })
  const target = drag && destination(drag.item, drag.over)
  const nowSlot = columns.some(column => column.date === today) ? slotOf(nowTime) : null

  useEffect(() => {
    if (scroller.current && nowRow.current) scroller.current.scrollTop = nowRow.current.offsetTop - 140
  }, [])

  return (
    <div ref={scroller} aria-busy={isLoading} className="relative hidden max-h-[max(380px,calc(100dvh-280px))] overflow-auto rounded-b-[10px] border-t border-line md:block">
      <table className="w-full table-fixed border-separate border-spacing-0" style={{ minWidth: 64 + columns.length * (week ? 88 : 190) }}>
        <caption className="sr-only">{label}{isLoading && ', loading'}</caption>
        <colgroup><col className="w-16" />{columns.map(column => <col key={column.key} />)}</colgroup>
        <thead className={cn(single && 'sr-only')}>
          <tr>
            <th scope="col" className="sticky top-0 left-0 z-30 border-b border-line bg-sheet"><span className="sr-only">Time</span></th>
            {columns.map(column => <th key={column.key} scope="col" className="sticky top-0 z-20 border-b border-l border-line bg-sheet p-1 text-left align-top text-sm font-normal">{column.head}</th>)}
          </tr>
        </thead>
        <tbody>
          {times.map((time, index) => {
            const onTheHour = time.endsWith(':00')
            const edge = index > 0 && cn('border-t', onTheHour ? 'border-t-line' : 'border-t-line/50')
            const nowAt = time === nowSlot ? { top: `${(minutesOf(nowTime) - minutesOf(time)) / minutes * 100}%` } : undefined
            return (
              <tr key={time} ref={nowAt ? nowRow : undefined}>
                <th scope="row" className={cn('sticky left-0 z-10 bg-sheet pt-1.5 pr-2.5 text-right align-top text-sm font-normal tabular-nums', onTheHour ? 'text-ink' : 'text-mute', edge)}>
                  {/* The current time takes the place of the hour it would cover. */}
                  <span className={cn(nowAt && minutesOf(nowTime) - minutesOf(time) < minutes * 0.75 && 'opacity-0')}>{time}</span>
                  {nowAt && <span className="absolute right-0 -translate-y-1/2 bg-sheet px-2.5 font-semibold text-pen" style={nowAt}><span className="sr-only">Now </span>{nowTime}</span>}
                </th>
                {columns.map(column => {
                  const here = column.rows.filter(row => slotOf(clock(row.appointment_time)) === time)
                  const free = desk.canBook && !column.closed
                  const cell = cellOf(column, time)
                  const book = () => onBook(column.date, time, column.doctorId)
                  return (
                    <td key={column.key} data-cell={onMove && column.takes && !column.closed ? cell : undefined} className={cn('relative h-11 border-l border-l-line p-1 align-top', edge, column.closed && 'bg-well')}>
                      {nowAt && column.date === today && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-pen" style={nowAt} />}
                      {target && drag.over === cell && <span aria-hidden="true" className="pointer-events-none absolute inset-0.5 z-[3] rounded-md border-2 border-pen-fill bg-pen-tint/60" />}
                      {isLoading && index % 4 === 1 && !column.closed && <span aria-hidden="true" className="skeleton h-9" />}
                      {here.length > 0 ? (
                        <div className="flex items-start gap-1">
                          <div className="grid min-w-0 flex-1 gap-1">
                            {here.map(row => week ? <WeekBlock key={row.id} row={row} desk={desk} slot={time} withDoctor={withDoctor} /> : <DayBlock key={row.id} row={row} desk={desk} slot={time} narrow={!single} isLifted={drag?.item.id === row.id}
                              onPickUp={onMove && !column.closed && !FINAL.includes(row.status) && !hasStarted(row) ? pickUp(row) : undefined} />)}
                          </div>
                          {free && !week && <button type="button" onClick={book} className="btn btn-quiet btn-icon btn-sm" aria-label={`Book another at ${time}, ${column.name}`} data-tip={`Book another at ${time}`}>{Icons.plus}</button>}
                        </div>
                      ) : free && !drag && (
                        // Not a tab stop: with the keyboard, the button at the top of the page books any time.
                        <button type="button" tabIndex={-1} onClick={book} aria-label={`Book ${time}, ${column.name}`} className="absolute inset-0.5 z-[1] rounded-md px-2.5 text-left text-sm font-medium text-pen opacity-0 hover:bg-pen-tint hover:opacity-100 focus-visible:opacity-100">Book {time}</button>
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      {drag && createPortal(
        <div ref={dragLabel} aria-hidden="true" className="drag-label">
          <span className="block truncate font-semibold">{patientName(drag.item.patient, `Patient ${drag.item.patient_id}`)}</span>
          {target ? <span className="block text-sm">Move to {target.name}, <span className="tabular-nums">{target.time}</span>{target.others > 0 && <span className="block text-warn">{target.others} already booked then</span>}</span>
            : <span className="block text-sm text-mute">Drop on a doctor and time</span>}
        </div>, document.body)}
    </div>
  )
}

/** The same day on a phone: a list instead of a grid. */
function DayList({ rows, desk, isToday, withDoctor }: { rows: Appointment[]; desk: Desk; isToday: boolean; withDoctor: boolean }) {
  const before = isToday ? rows.filter(row => +new Date(row.appointment_time) <= +desk.now).length : -1
  const nowMark = <li key="now" className="flex items-center gap-2 px-4 text-sm font-semibold text-pen tabular-nums">Now {clock(desk.now)}<span className="h-0.5 flex-1 bg-pen" /></li>
  const items = rows.map(row => (
    <li key={row.id} className="relative grid grid-cols-[48px_minmax(0,1fr)] gap-x-2 px-4 py-3">
      <span className={cn('tabular-nums', isOver(row) ? 'text-mute' : 'font-semibold')}>{clock(row.appointment_time)}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-36"><NameButton row={row} desk={desk} /><p className="text-sm text-mute">{facts(row, withDoctor)}</p><Progress row={row} now={desk.now} /></div>
        <BlockActions row={row} desk={desk} />
      </div>
    </li>
  ))
  return <ul className="divide-y divide-line">{before < 0 ? items : [...items.slice(0, before), nowMark, ...items.slice(before)]}</ul>
}

// ─── Month ────────────────────────────────────────────────────────────────────

function MonthGrid({ days, selected, today, rowsOn, closures, isLoading, onPick }: {
  isLoading: boolean; days: string[]; selected: string; today: string; rowsOn: (day: string) => Appointment[]; closures?: ClinicClosures; onPick: (day: string) => void
}) {
  return (
    <div aria-busy={isLoading} className="grid grid-cols-7 overflow-hidden rounded-b-[10px] border-t border-line">
      {days.slice(0, 7).map(day => <div key={day} aria-hidden="true" className="px-2 py-1.5 text-sm text-mute max-md:text-center">{inWords(day, { weekday: 'short' })}</div>)}
      {days.map(day => {
        const rows = rowsOn(day), closed = closureReason(closures, day), isThisMonth = day.slice(0, 7) === selected.slice(0, 7)
        return (
          <button key={day} type="button" onClick={() => onPick(day)} aria-current={day === today ? 'date' : undefined}
            className={cn('flex min-h-16 min-w-0 flex-col gap-1 border-t border-l border-line p-1 text-left hover:bg-pen-tint nth-[7n+1]:border-l-0 md:min-h-28 md:p-2', (closed || !isThisMonth) && 'bg-well', day === selected && 'bg-pen-tint')}>
            <span className="flex items-baseline gap-1.5 max-md:flex-col max-md:items-center max-md:gap-0">
              <span className="sr-only">{fmtDay(day)}</span>
              <span aria-hidden="true" className={cn('text-md tabular-nums', isThisMonth ? 'font-semibold' : 'text-mute', day === today && 'text-pen')}>{Number(day.slice(8))}</span>
              {day === today && <span className="text-xs font-semibold text-pen">Today</span>}
              {rows.length > 0 && <span className="text-sm text-mute tabular-nums md:ml-auto">{rows.length}<span className="max-lg:sr-only"> booked</span></span>}
            </span>
            {closed && <span className="block w-full truncate text-xs text-warn max-md:text-center md:text-sm">Closed<span className="max-md:sr-only">: {closed}</span></span>}
            <span className="hidden w-full min-w-0 text-sm md:block">
              {isLoading && isThisMonth && !closed && <span aria-hidden="true" className="skeleton mt-1 h-3 w-4/5" />}
              {rows.slice(0, 2).map(row => <span key={row.id} className={cn('block truncate', isOver(row) && 'text-mute', isMissed(row) && 'line-through')}><span className="tabular-nums">{clock(row.appointment_time)}</span> {patientName(row.patient, `Patient ${row.patient_id}`)}</span>)}
              {rows.length > 2 && <span className="block text-mute">and {rows.length - 2} more</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ─── Booking ──────────────────────────────────────────────────────────────────

interface BookingForm {
  doctor_id: string
  appointment_type_id: string
  appointment_time: string
  status: string
}

const EMPTY_PATIENT = {
  first_name: '',
  last_name: '',
  dob: '',
  gender: '',
  contact_number: '',
  email: '',
  blood_group: '',
  emergency_contact: '',
  emergency_phone: '',
  address: '',
  opd_number: '',
  language: '',
  is_active: 1,
}

const patientFacts = (patient: Patient) => [ageSex(patient), patient.contact_number, patient.opd_number].filter(Boolean).join(', ')

function PatientPicker({ focus, onPick, onNew }: { focus: boolean; onPick: (patient: Patient) => void; onNew?: (typed: string) => void }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 300)
    return () => clearTimeout(timer)
  }, [search])
  const patients = usePatients(debounced, { enabled: !!debounced })
  const isSearching = patients.isFetching || search !== debounced
  const found = patients.data ?? []

  return (
    <div className="mb-4 border-b border-line pb-4">
      <div className="flex items-end gap-2">
        <Field label={t('appointments.searchPatient')} className="flex-1">
          <input type="search" data-autofocus autoFocus={focus} autoComplete="off" className="input" value={search} placeholder={t('appointments.searchPlaceholder')} onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && search && !isSearching && found[0]) { event.preventDefault(); onPick(found[0]) } }} />
        </Field>
        {onNew && <button type="button" onClick={() => onNew(search)} className="btn">{Icons.userPlus}{t('appointments.newPatientBtn')}</button>}
      </div>
      {search && (isSearching ? <p role="status" className="pt-3 text-mute">{t('appointments.searching')}</p>
        : patients.isError ? <LoadError what="patients" onRetry={() => void patients.refetch()} className="mx-0 mt-3 mb-0" />
        : found.length === 0 ? <p role="status" className="pt-3 text-mute">{t('appointments.noneFound')}</p>
        : (
          <ul className="-mx-2.5 mt-2 max-h-60 overflow-y-auto">
            {found.slice(0, 30).map(patient => (
              <li key={patient.id}>
                <button type="button" onClick={() => onPick(patient)} className="menu-item">
                  <span className="min-w-0"><span className="block font-semibold">{patientName(patient)}</span><span className="block text-sm text-mute">{patientFacts(patient)}</span></span>
                </button>
              </li>
            ))}
            {found.length > 30 && <li className="px-2.5 py-2 text-mute">and {found.length - 30} more. Type more of the name, or the phone number.</li>}
          </ul>
        ))}
    </div>
  )
}

/** Registers someone without leaving the booking. */
function NewPatientDialog({ typed, onClose, onSaved }: { typed: string; onClose: () => void; onSaved: (patient: Patient) => void }) {
  const { t } = useTranslation()
  const create = useCreatePatient()
  const [form, setForm] = useState(() => {
    const text = typed.trim()
    if (/^[+\d][\d\s-]*$/.test(text)) return { ...EMPTY_PATIENT, contact_number: text }
    const [first, ...rest] = text.split(/\s+/)
    return { ...EMPTY_PATIENT, first_name: first, last_name: rest.join(' ') }
  })
  const field = (key: Exclude<keyof typeof EMPTY_PATIENT, 'is_active'>) => ({
    className: 'input', value: form[key],
    onChange: (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value })),
  })
  const save = async (event: FormEvent) => {
    event.preventDefault()
    try {
      const patient = await create.mutateAsync(form)
      toast.success('Patient saved')
      onSaved(patient)
    } catch { /* shown above the buttons */ }
  }

  return (
    <Modal onClose={onClose} title="New patient" keepOpen footer={<>
      <button type="button" onClick={onClose} className="btn">{t('common.back')}</button>
      <button type="submit" form="new-patient" disabled={create.isPending} className="btn btn-primary">{Icons.check}{create.isPending ? t('common.saving') : 'Save patient'}</button>
    </>}>
      <form id="new-patient" onSubmit={save} className="grid gap-3.5 sm:grid-cols-2">
        <Field label="First name" required><input data-autofocus {...field('first_name')} /></Field>
        <Field label="Last name" required><input {...field('last_name')} /></Field>
        <Field label="Phone number" required><input type="tel" {...field('contact_number')} /></Field>
        <Field label="OPD or medical record number" required><input {...field('opd_number')} /></Field>
        <Field label="Date of birth" required><input type="date" max={localDate()} {...field('dob')} /></Field>
        <Field label="Gender" required>
          <select {...field('gender')}><option value="">{t('common.select')}</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select>
        </Field>
        <Field label="Blood group" hint="Leave empty if not known"><input list="quick-patient-blood-groups" {...field('blood_group')} /></Field>
        <Field label="Preferred language"><input list="quick-patient-languages" {...field('language')} /></Field>
        <datalist id="quick-patient-blood-groups">{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(group => <option key={group} value={group} />)}</datalist>
        <datalist id="quick-patient-languages">{['Telugu', 'Hindi', 'English', 'Tamil', 'Kannada', 'Malayalam', 'Urdu', 'Marathi', 'Bengali'].map(language => <option key={language} value={language} />)}</datalist>
      </form>
      {create.isError && <Notice tone="alert" role="alert" className="mt-4">{problem(create.error, 'Could not save the patient. Try again.')}</Notice>}
    </Modal>
  )
}

/** One of the lists a form needs, or the reason it is missing. */
interface Choices<T> { data?: T[]; isError: boolean; refetch: () => unknown }

function BookingDialog({ isWalkin, suggested, presetPatientId, doctors, types, statuses, closures, onClose }: {
  isWalkin: boolean
  /** Fills every field the user has not touched, also when it arrives late. */
  suggested: BookingForm
  presetPatientId?: number
  doctors: Choices<User>; types: Choices<AppointmentType>; statuses: Choices<AppointmentStatusConfig>
  closures?: ClinicClosures
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const create = useCreateAppointment()
  const preset = usePatient(presetPatientId)
  const [touched, setTouched] = useState<Partial<BookingForm>>({})
  const [picked, setPicked] = useState<Patient | null>()
  const [registering, setRegistering] = useState<string | null>(null)
  const [error, setError] = useState('')

  const form = { ...suggested, ...touched }
  const patient = picked === undefined ? preset.data : picked
  const closed = closureReason(closures, form.appointment_time.slice(0, 10))
  const statusNames = statuses.data?.map(status => status.name) ?? []
  const action = isWalkin ? 'Add walk-in' : t('appointments.scheduleAppointment')

  const field = (key: keyof BookingForm) => ({
    className: 'input', value: form[key],
    onChange: (event: { target: { value: string } }) => setTouched(current => ({ ...current, [key]: event.target.value })),
  })
  const pick = (chosen: Patient) => { setPicked(chosen); setRegistering(null); setError('') }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!patient) { setError('Choose a patient first.'); return }
    if (closed) { setError(`Clinic closed: ${closed}. Choose another date.`); return }
    setError('')
    try {
      const saved = await create.mutateAsync({
        patient_id: Number(patient.id),
        doctor_id: Number(form.doctor_id),
        appointment_type_id: Number(form.appointment_type_id),
        appointment_time: form.appointment_time + (form.appointment_time.length === 16 ? ':00' : ''),
        status: form.status,
      })
      const token = saved?.token_number ? `, token ${saved.token_number}` : ''
      toast.success(isWalkin ? `Walk-in added${token}` : `Appointment scheduled for ${fmtShortDate(form.appointment_time)}, ${clock(form.appointment_time)}${token}`)
      onClose()
    } catch (failure) {
      setError(problem(failure, 'Could not book the appointment. Try again.'))
    }
  }

  return (
    <Modal onClose={onClose} title={isWalkin ? 'Add walk-in' : t('appointments.scheduleTitle')} keepOpen footer={<>
      <button type="button" onClick={onClose} className="btn">{t('common.cancel')}</button>
      <button type="submit" form="booking" disabled={create.isPending || !!closed} className="btn btn-primary">{Icons.check}{create.isPending ? t('common.saving') : action}</button>
    </>}>
      {patient ? (
        <div className="mb-4 flex items-center gap-3 border-b border-line pb-4">
          <div className="min-w-0 flex-1"><p className="font-semibold">{patientName(patient)}</p><p className="text-sm text-mute">{patientFacts(patient)}</p></div>
          <button type="button" autoFocus={!!picked} onClick={() => setPicked(null)} className="btn btn-sm">{t('appointments.change')}</button>
        </div>
      ) : preset.isLoading && picked === undefined ? <Loading rows={1} className="mb-4 px-0 py-0" />
        : <>
          {preset.isError && picked === undefined && <LoadError what="the chosen patient" onRetry={() => void preset.refetch()} className="mx-0 mb-4" />}
          <PatientPicker focus={picked === null} onPick={pick} onNew={can(me, 'manage_patients') ? setRegistering : undefined} />
        </>}

      <form id="booking" onSubmit={submit} className="grid gap-3.5 sm:grid-cols-2">
        <Field label={t('appointments.doctor')} required>
          <select {...field('doctor_id')}>
            <option value="">{t('appointments.selectDoctor')}</option>
            {doctors.data?.map(doctor => <option key={doctor.id} value={doctor.id}>{doctorName(doctor)}</option>)}
          </select>
        </Field>
        <Field label={t('appointments.appointmentType')} required>
          <select {...field('appointment_type_id')}>
            <option value="">{t('appointments.selectType')}</option>
            {types.data?.map(type => <option key={type.id} value={type.id}>{type.name}, {fmtMoney(type.rate)}</option>)}
          </select>
        </Field>
        <Field label={t('appointments.dateTimeField')} required error={closed && `Clinic closed: ${closed}. Choose another date.`}>
          <input type="datetime-local" {...field('appointment_time')} />
        </Field>
        <Field label={t('settings.colStatus')} required>
          <select {...field('status')}>
            {[...new Set([form.status, ...statusNames])].map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </Field>
      </form>
      {([['doctors', doctors], ['appointment types', types], ['statuses', statuses]] as const).map(([what, list]) => list.isError && <LoadError key={what} what={what} onRetry={() => void list.refetch()} className="mx-0 mt-4 mb-0" />)}
      {error && <Notice tone="alert" role="alert" className="mt-4">{error}</Notice>}
      {registering !== null && <NewPatientDialog typed={registering} onClose={() => setRegistering(null)} onSaved={pick} />}
    </Modal>
  )
}

// ─── One appointment ──────────────────────────────────────────────────────────

function ConfirmDialog({ title, action, icon, keep, isPending, error, onConfirm, onClose, children }: {
  title: string; action: string; icon?: ReactNode; keep: string; isPending: boolean; error?: string | null; onConfirm: () => void; onClose: () => void; children: ReactNode
}) {
  return (
    <Modal size="sm" onClose={onClose} title={title} footer={<>
      <button type="button" data-autofocus onClick={onClose} className="btn">{keep}</button>
      <button type="button" onClick={onConfirm} disabled={isPending} className="btn btn-danger">{icon}{action}</button>
    </>}>
      <p>{children}</p>
      {error && <Notice tone="alert" role="alert" className="mt-4">{error}</Notice>}
    </Modal>
  )
}

function MoveForm({ row, doctors, closures, isPending, onSave, onClose }: {
  row: Appointment; doctors: [number, string][]; closures?: ClinicClosures; isPending: boolean
  onSave: (to: AppointmentMove) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const before = `${dayOf(row)}T${clock(row.appointment_time)}`
  const [time, setTime] = useState(before)
  const [doctorId, setDoctorId] = useState(String(row.doctor_id))
  const closed = time !== before ? closureReason(closures, time.slice(0, 10)) : null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!closed) onSave({ ...(time !== before && { appointment_time: `${time}:00` }), ...(doctorId !== String(row.doctor_id) && { doctor_id: Number(doctorId) }) })
  }
  return (
    <form onSubmit={submit} className="my-4 grid gap-3.5 border-y border-line py-4 sm:grid-cols-2">
      <Field label={t('appointments.dateTimeField')} required error={closed && `Clinic closed: ${closed}. Choose another date.`}>
        <input type="datetime-local" autoFocus className="input" value={time} onChange={event => setTime(event.target.value)} />
      </Field>
      <Field label={t('appointments.doctor')} required hint={hasStarted(row) ? 'The consultation has started, so the doctor stays the same.' : undefined}>
        <select className="input" disabled={hasStarted(row)} value={doctorId} onChange={event => setDoctorId(event.target.value)}>{doctors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </Field>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <button type="button" onClick={onClose} className="btn btn-quiet">{t('common.cancel')}</button>
        <button type="submit" disabled={isPending || !!closed || (time === before && doctorId === String(row.doctor_id))} className="btn">{Icons.check}Move appointment</button>
      </div>
    </form>
  )
}

function AppointmentDialog({ id, listed, desk, doctors, statuses, closures, onClose }: {
  id: number; listed?: Appointment; desk: Desk; doctors: [number, string][]; statuses: Choices<AppointmentStatusConfig>; closures?: ClinicClosures; onClose: () => void
}) {
  const { t } = useTranslation()
  const details = useAppointment(id)
  const save = useUpdateAppointment()
  const move = useMoveAppointment()
  const remove = useDeleteAppointment()
  const [isMoving, setIsMoving] = useState(false)
  const [asking, setAsking] = useState<string | null>(null)

  if (!details.data) return (
    <Modal onClose={onClose} title={t('appointments.detailsTitle')}>
      {details.isError
        ? <Notice tone="warn" role="alert">{t('appointments.couldNotLoad')} <button type="button" className="link" onClick={() => void details.refetch()}>Try again</button></Notice>
        : <Loading rows={4} className="px-0" />}
    </Modal>
  )

  // Only the list says whether a consultation was already started.
  const row: Appointment = { ...details.data, encounter_id: details.data.encounter_id ?? listed?.encounter_id, encounter_status: details.data.encounter_status ?? listed?.encounter_status }
  const name = patientName(row.patient, `Patient ${row.patient_id}`)
  const when = `${fmtDay(row.appointment_time)}, ${clock(row.appointment_time)}`
  const isFinal = FINAL.includes(row.status)
  const canChange = desk.manages && !isFinal
  const { bills } = desk, bill = bills.billOf(row)
  const checkIn = canCheckIn(row, desk)
  const isDeleting = asking === 'delete'
  const status = save.isPending || (save.isSuccess && details.isFetching) ? save.variables.data.status : row.status

  const change = async (patch: Partial<AppointmentInput>, done?: string) => {
    try {
      // At first the dialog shows the copy from the list. What is saved here replaces the appointment, so take the newest.
      const latest = details.isPlaceholderData ? (await details.refetch({ cancelRefetch: false, throwOnError: true })).data ?? row : row
      await save.mutateAsync({
        id: row.id,
        data: {
          patient_id: latest.patient_id,
          doctor_id: latest.doctor_id,
          appointment_type_id: latest.appointment_type_id ?? latest.appointment_type?.id ?? null,
          appointment_time: latest.appointment_time,
          status: latest.status,
          ...patch,
        },
      })
      if (done) toast.success(done)
      setAsking(null)
    } catch { /* shown in the dialog */ }
  }
  const moveTo = async (to: AppointmentMove) => {
    try {
      const moved = await move.mutateAsync({ id: row.id, ...to })
      toast.success(`Appointment moved to ${doctorName(moved.doctor)}, ${fmtDay(moved.appointment_time)}, ${clock(moved.appointment_time)}`)
      setIsMoving(false)
    } catch { /* shown in the dialog */ }
  }
  const confirm = async () => {
    if (!isDeleting) { void change({ status: asking! }, asking === 'Cancelled' ? 'Appointment cancelled' : undefined); return }
    try {
      await remove.mutateAsync(row.id)
      toast.success('Appointment deleted')
      onClose()
    } catch { /* shown in the dialog */ }
  }
  const ask = (what: string) => { save.reset(); move.reset(); remove.reset(); setAsking(what) }
  const saveError = save.isError ? problem(save.error, 'Could not save the change. Try again.') : null
  const moveError = move.isError ? errorText(move.error, 'The appointment was not moved.') : null
  const deleteError = remove.isError ? problem(remove.error, 'Could not delete the appointment. Try again.') : null

  return (
    <Modal onClose={onClose} title={name} keepOpen={isMoving}
      sub={<>{[ageSex(row.patient), row.patient?.dob ? `born ${fmtDate(row.patient.dob)}` : 'date of birth not recorded'].filter(Boolean).join(', ')}{row.patient?.contact_number && <>, <a className="link" href={`tel:${row.patient.contact_number}`}>{row.patient.contact_number}</a></>}</>}
      footer={<>
        {canChange && <button type="button" onClick={() => ask('delete')} className="btn btn-danger md:mr-auto md:!px-2.5">{Icons.trash}{t('common.delete')}</button>}
        {canChange && <button type="button" onClick={() => ask('Cancelled')} className="btn md:!px-2.5">{Icons.ban}Cancel appointment</button>}
        {isOver(row) || !desk.clinical
          ? <Link to={isOver(row) ? consultationPath(row) : `/patients/${row.patient_id}`} className="btn md:!px-2.5" aria-label={`Open the chart of ${name}`}>{Icons.clipboard}Chart</Link>
          : <Link to={consultationPath(row)} className={cn('btn md:!px-2.5', !checkIn && 'btn-primary')} aria-label={row.encounter_id ? 'Resume consultation' : 'Start consultation'}>{Icons.stethoscope}{row.encounter_id ? 'Resume' : 'Start'}</Link>}
        {checkIn && <button type="button" onClick={() => desk.checkIn(row)} className="btn btn-primary md:!px-2.5">{Icons.userCheck}Check in</button>}
      </>}>
      <dl className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5 [&>dt]:text-mute">
        <dt>{t('appointments.dateTime')}</dt>
        <dd className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold">{when}</span>{canChange && !isMoving && <button type="button" onClick={() => { save.reset(); move.reset(); setIsMoving(true) }} className="btn btn-sm">{Icons.calendar}Move</button>}</dd>
        <dt>{t('appointments.doctor')}</dt><dd>{doctorName(row.doctor)}</dd>
        <dt>{t('appointments.type')}</dt><dd>{row.appointment_type?.name || t('appointments.general')}</dd>
        {row.token_number && <><dt>Token</dt><dd className="tabular-nums">{row.token_number}</dd></>}
        {bills.state !== 'hidden' && <>
          <dt>Bill</dt>
          <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {bill ? <BillSign bill={bill} /> : <span className={bills.state === 'failed' ? 'text-warn' : 'text-mute'}>{{ loading: 'Checking…', failed: 'Could not load bills', ready: 'None found', hidden: '' }[bills.state]}</span>}
            {bills.canBill && bill && !isPaid(bill) && <button type="button" onClick={() => bills.collect(bill, row)} className="btn btn-sm">{Icons.rupee}Collect payment</button>}
            {bills.canBill && bills.state === 'ready' && <button type="button" onClick={() => bills.create(row)} className={cn('btn btn-sm', bill && 'btn-quiet')}>{Icons.billing}{bill ? 'Create another bill' : 'Create bill'}</button>}
          </dd>
        </>}
      </dl>

      {isMoving && <MoveForm row={row} doctors={doctors} closures={closures} isPending={move.isPending} onClose={() => { move.reset(); setIsMoving(false) }} onSave={to => void moveTo(to)} />}
      {!asking && moveError && <Notice tone="alert" role="alert" className="mb-4">{moveError}</Notice>}

      {!desk.manages ? <p className="mt-4"><VisitStatus status={row.status} /></p> : statuses.isError ? <LoadError what="statuses" onRetry={() => void statuses.refetch()} className="mx-0 mt-4 mb-0" /> : (
        <Field label={t('settings.colStatus')} className="mt-4" hint={isFinal ? 'A finished or cancelled appointment can no longer be changed.' : undefined}>
          <select disabled={isFinal || save.isPending} className="input" value={status}
            onChange={event => { if (FINAL.includes(event.target.value)) ask(event.target.value); else void change({ status: event.target.value }) }}>
            {[...new Set([status, ...(statuses.data?.map(item => item.name) ?? [])])].map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </Field>
      )}
      {!asking && saveError && <Notice tone="alert" role="alert" className="mt-4">{saveError}</Notice>}
      {desk.failed?.id === row.id && <Notice tone="alert" role="alert" className="mt-4">{desk.failed.message}</Notice>}

      {asking && (
        <ConfirmDialog title={isDeleting ? t('appointments.deletePrompt') : asking === 'Cancelled' ? 'Cancel this appointment?' : `Mark as ${asking}?`}
          action={isDeleting ? t('common.delete') : asking === 'Cancelled' ? 'Cancel appointment' : `Mark as ${asking}`} icon={isDeleting ? Icons.trash : asking === 'Cancelled' ? Icons.ban : undefined} keep="Keep as it is"
          isPending={save.isPending || remove.isPending} error={isDeleting ? deleteError : saveError} onConfirm={() => void confirm()} onClose={() => setAsking(null)}>
          {name}, {when}. {isDeleting ? 'It is removed for good. To keep a record, cancel it instead.' : 'This cannot be changed afterwards.'}
        </ConfirmDialog>
      )}
    </Modal>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AppointmentsPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { data: me } = useMe()
  const now = useNow()
  const today = localDate(now)
  const [searchParams, setSearchParams] = useSearchParams()

  const [view, setView] = useState<CalendarView>('day')
  const [selectedDate, setSelectedDate] = useState(() => localDate())
  const [pickedDoctor, setPickedDoctor] = useState<number | null>(null)
  const [booking, setBooking] = useState<{ isWalkin: boolean; date?: string; time?: string; doctorId?: number } | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [checkInError, setCheckInError] = useState<Desk['failed']>(null)

  const weekDays = useMemo(() => daysFromMonday(midnight(selectedDate), 7), [selectedDate])
  const monthDays = useMemo(() => getMonthDays(selectedDate), [selectedDate])
  const days = view === 'month' ? monthDays : weekDays
  const range = view === 'day' ? { appointment_date: selectedDate } : { start_date: days[0], end_date: days[days.length - 1] }

  const canBook = can(me, 'manage_appointments') && can(me, 'view_patients')

  const settings = useSettings()
  const closures = useClinicClosures()
  const statuses = useAppointmentStatuses()
  const types = useAppointmentTypes()
  const doctors = useDoctors()
  const appointments = useAppointments(range)
  const bills = useBillDesk({ start: range.start_date || selectedDate, end: range.end_date || selectedDate, oneDay: view === 'day' })

  const checkIn = useUpdateAppointmentStatus()
  const moving = useMoveAppointment()
  const lastMove = useRef<Id | null>(null)

  const slots = useMemo(() => generateTimeSlots(settings.data?.start_time, settings.data?.end_time, settings.data?.slot_duration_minutes), [settings.data])
  const minutes = parseInt(settings.data?.slot_duration_minutes ?? '', 10) || 30

  const all = useMemo(() => (appointments.data ?? []).filter(row => row.appointment_time), [appointments.data])
  // Everyone who can be booked, and anyone who still has appointments here.
  const doctorNames = useMemo(() => [...new Map([
    ...(doctors.data ?? []).map(doctor => [doctor.id, doctorName(doctor)] as const),
    ...all.filter(row => !doctors.data?.some(doctor => doctor.id === row.doctor_id)).map(row => [row.doctor_id, doctorName(row.doctor)] as const),
  ])], [doctors.data, all])
  const doctorId = doctorNames.some(([id]) => id === pickedDoctor) ? pickedDoctor : null
  const rows = useMemo(() => doctorId ? all.filter(row => row.doctor_id === doctorId) : all, [all, doctorId])
  const byDay = useMemo(() => rows.reduce((map, row) => map.set(dayOf(row), [...(map.get(dayOf(row)) ?? []), row]), new Map<string, Appointment[]>()), [rows])
  const rowsOn = (day: string) => byDay.get(day) ?? []
  const withDoctor = !doctorId && doctorNames.length > 1

  // Without opening hours and doctors nobody knows the lines of the calendar. Drawing half of them first made it jump.
  const isFrameless = view !== 'month' && (settings.isPending || doctors.isPending)
  const isPending = appointments.isPending || isFrameless

  // ── Doing things ──

  const desk: Desk = {
    now,
    canBook: canBook && !isPending,
    manages: can(me, 'manage_appointments'),
    clinical: can(me, 'manage_clinical') && !atFrontDesk(me),
    bills,
    open: id => { setCheckInError(null); setOpenId(id) },
    checkIn: row => {
      setCheckInError(null)
      checkIn.mutate({ id: row.id, status: 'Waiting' }, {
        onError: error => setCheckInError({ id: row.id, message: problem(error, 'Could not check in. Try again.') }),
      })
    },
    failed: checkInError,
  }

  /** After a drag. No question first: it can be undone, and no message goes to the patient. */
  const move = async (row: Appointment, to: AppointmentMove, isUndo = false) => {
    const name = patientName(row.patient, `Patient ${row.patient_id}`)
    if (lastMove.current) toast.dismiss(lastMove.current)
    try {
      const moved = await moving.mutateAsync({ id: row.id, ...to })
      const back = { ...(to.doctor_id !== undefined && { doctor_id: row.doctor_id }), ...(to.appointment_time !== undefined && { appointment_time: row.appointment_time }) }
      lastMove.current = toast.success(<span>{name} {isUndo ? 'is back with' : 'moved to'} {doctorName(moved.doctor)}, {clock(moved.appointment_time)}. {!isUndo && <button type="button" className="link" onClick={() => void move(row, back, true)}>Undo</button>}</span>, { autoClose: 8000 })
    } catch (error) {
      lastMove.current = toast.error(errorText(error, `${name} was not moved.`), { autoClose: 8000 })
    }
  }

  // The "New" menu and the Today page link here with ?action=book or ?action=walkin, optionally with &patient_id=.
  const action = searchParams.get('action')
  const opened = booking ?? (action === 'walkin' || action === 'book' ? { isWalkin: action === 'walkin' } : null)
  const closeBooking = () => {
    setBooking(null)
    if (action) setSearchParams(current => {
      const next = new URLSearchParams(current)
      next.delete('action')
      next.delete('patient_id')
      return next
    }, { replace: true })
  }
  const suggestBooking = (start: NonNullable<typeof opened>): BookingForm => {
    if (start.isWalkin) {
      const type = types.data?.find(item => item.name.toLowerCase().includes('walk')) ?? types.data?.[0]
      return { doctor_id: String(doctorId ?? doctors.data?.[0]?.id ?? ''), appointment_type_id: String(type?.id ?? ''), appointment_time: `${today}T${clock(now)}`, status: 'Waiting' }
    }
    const date = start.date ?? selectedDate
    const doctor = start.doctorId ?? doctorId ?? (doctors.data?.length === 1 ? doctors.data[0].id : undefined)
    const from = date === today ? clock(now) : '09:00'
    const taken = all.filter(row => row.doctor_id === doctor && dayOf(row) === date && !isMissed(row)).map(row => clock(row.appointment_time))
    const time = start.time ?? slots.find(slot => slot >= from && !taken.includes(slot)) ?? from
    return { doctor_id: String(doctor ?? ''), appointment_type_id: '', appointment_time: `${date}T${time}`, status: 'Scheduled' }
  }

  const step = (delta: number) => {
    const date = midnight(selectedDate)
    if (view === 'month') {
      const lastDay = new Date(date.getFullYear(), date.getMonth() + delta + 1, 0).getDate()
      date.setMonth(date.getMonth() + delta, Math.min(date.getDate(), lastDay))
    } else date.setDate(date.getDate() + delta * (view === 'week' ? 7 : 1))
    setSelectedDate(localDate(date))
  }
  const openDay = (day: string) => { setSelectedDate(day); setView('day') }

  // ── What to show ──

  const closedToday = closureReason(closures.data, selectedDate)
  // The week around the day is fetched quietly. Its other days, and the week view, then open at once.
  const hasDay = view === 'day' && appointments.isSuccess
  const weekStart = weekDays[0], weekEnd = weekDays[6]
  useEffect(() => {
    if (!hasDay) return
    const week = { start_date: weekStart, end_date: weekEnd }
    void queryClient.prefetchQuery({ queryKey: ['appointments', week], queryFn: () => getAppointments(week) })
  }, [hasDay, weekStart, weekEnd, queryClient])
  const counted = view === 'day' ? rows : days.filter(day => view === 'week' || day.slice(0, 7) === selectedDate.slice(0, 7)).flatMap(rowsOn)
  const countAt = (stage: ReturnType<typeof stageOf>) => counted.filter(row => stageOf(row) === stage).length
  const summary = isPending || appointments.isError ? ' ' : [
    t('appointments.count', { count: counted.length }),
    view === 'day' && countAt('waiting') > 0 && `${countAt('waiting')} waiting`,
    view === 'day' && countAt('consulting') > 0 && `${countAt('consulting')} with doctor`,
  ].filter(Boolean).join(', ')
  const heading = view === 'day' ? fmtDay(selectedDate) : view === 'week' ? `${fmtShortDate(weekDays[0])} to ${fmtDate(weekDays[6])}` : inWords(selectedDate, { month: 'long', year: 'numeric' })
  const showsToday = view === 'day' ? selectedDate === today : view === 'week' ? weekDays.includes(today) : selectedDate.slice(0, 7) === today.slice(0, 7)

  const doctorColumns = (): Column[] => {
    const shown = doctorId ? doctorNames.filter(([id]) => id === doctorId)
      : doctorNames.filter(([id]) => rows.some(row => row.doctor_id === id) || doctors.data?.find(doctor => doctor.id === id)?.is_active !== false)
    const column = { date: selectedDate, closed: closedToday }
    if (!shown.length) return [{ ...column, key: 'all', name: fmtDay(selectedDate), head: t('appointments.title'), rows }]
    return shown.map(([id, name]) => {
      const own = rows.filter(row => row.doctor_id === id)
      return { ...column, key: String(id), doctorId: id, name, rows: own, takes: doctors.data?.some(doctor => doctor.id === id && doctor.is_active !== false), head: <span className="block px-1.5 py-1"><span className="block truncate font-semibold">{name}</span><span className="text-mute">{isPending ? <span className="skeleton mt-1 h-3 w-14" /> : `${own.length} booked`}</span></span> }
    })
  }
  const dayColumns = (): Column[] => weekDays.map(day => {
    const closed = closureReason(closures.data, day), count = rowsOn(day).length
    return {
      key: day, date: day, doctorId: doctorId ?? undefined, name: fmtDay(day), closed, rows: rowsOn(day),
      head: (
        <button type="button" onClick={() => openDay(day)} title={closed ? `Closed: ${closed}` : undefined} aria-current={day === today ? 'date' : undefined} className="block w-full rounded-md px-1.5 py-1 text-left hover:bg-pen-tint">
          <span className={cn('block truncate font-semibold', day === today && 'text-pen')}><span className="sr-only">Open </span>{inWords(day, { weekday: 'short', day: 'numeric' })}{day === today && ', today'}</span>
          {closed && <span className="block truncate text-warn">Closed: {closed}</span>}
          {(count > 0 || !closed) && <span className="block text-mute">{isPending ? <span className="skeleton mt-1 mb-0.5 h-3 w-12" /> : `${count} booked`}</span>}
        </button>
      ),
    }
  })
  const book = (date: string, time?: string, doctor?: number) => setBooking({ isWalkin: false, date, time, doctorId: doctor })

  const calendar = () => {
    const frame = <div className="h-[max(380px,calc(100dvh-280px))] overflow-hidden border-t border-line"><Loading shape="table" rows={9} label={t('appointments.loadingSchedule')} /></div>
    if (view === 'month') return <MonthGrid isLoading={isPending} days={monthDays} selected={selectedDate} today={today} rowsOn={rowsOn} closures={closures.data} onPick={openDay} />
    if (view === 'week') return isFrameless ? frame : (
      <>
        <TimeGrid key={weekDays[0]} week isLoading={isPending} label={heading} columns={dayColumns()} slots={slots} minutes={minutes} withDoctor={withDoctor} desk={desk} onBook={book} />
        <div className="border-t border-line md:hidden">
          {weekDays.map(day => {
            const closed = closureReason(closures.data, day)
            return (
              <section key={day}>
                <h3 className="flex flex-wrap gap-x-3 bg-well px-4 py-2.5"><button type="button" onClick={() => openDay(day)} className="link">{fmtDay(day)}{day === today && ', today'}</button>{closed && <span className="font-normal text-warn">Closed: {closed}</span>}</h3>
                {isPending ? <Loading rows={1} /> : rowsOn(day).length ? <DayList rows={rowsOn(day)} desk={desk} isToday={day === today} withDoctor={withDoctor} /> : <p className="px-4 py-3 text-mute">No appointments</p>}
              </section>
            )
          })}
        </div>
      </>
    )
    return (
      <>
        <div role="group" aria-label="Days of this week" className="grid grid-cols-7 gap-1 border-t border-line p-1.5">
          {weekDays.map(day => {
            const closed = closureReason(closures.data, day)
            return (
              <button key={day} type="button" aria-pressed={day === selectedDate} onClick={() => setSelectedDate(day)} title={closed ? `Closed: ${closed}` : undefined}
                className="flex min-w-0 flex-wrap items-baseline justify-center gap-x-1.5 rounded-md px-1 py-1.5 text-sm text-mute hover:bg-well aria-pressed:bg-pen-tint aria-pressed:font-semibold aria-pressed:text-pen max-md:flex-col max-md:flex-nowrap max-md:items-center">
                <span aria-hidden="true">{day === today ? t('appointments.today') : inWords(day, { weekday: 'short' })}</span>
                <span aria-hidden="true" className="text-md tabular-nums">{Number(day.slice(8))}</span>
                <span className="sr-only">{fmtDay(day)}</span>
                {closed && <span className="text-xs font-normal text-warn">Closed</span>}
              </button>
            )
          })}
        </div>
        {isFrameless ? frame : !slots.length && !rows.length && !isPending ? <Empty title="No appointments on this day" className="border-t border-line" /> : <>
          <TimeGrid key={`${selectedDate}-${doctorId}`} isLoading={isPending} label={heading} columns={doctorColumns()} slots={slots} minutes={minutes} desk={desk} onBook={book} onMove={desk.manages && !isPending ? move : undefined} />
          <div className="border-t border-line md:hidden">
            {isPending ? <Loading shape="list" rows={6} /> : rows.length ? <DayList rows={rows} desk={desk} isToday={selectedDate === today} withDoctor={withDoctor} /> : <Empty title="No appointments on this day" />}
          </div>
        </>}
      </>
    )
  }

  return (
    <div className="page">
      <PageHead title={t('appointments.title')} sub={summary}>
        {can(me, 'view_appointments') && <Link to="/admin-appointments" className="btn btn-quiet">{Icons.calendar}Next 3 months</Link>}
        {canBook && <button type="button" onClick={() => setBooking({ isWalkin: true })} className="btn">{Icons.walkIn}Add walk-in</button>}
        {canBook && <button type="button" onClick={() => book(selectedDate)} className="btn btn-primary">{Icons.calendarPlus}{t('appointments.scheduleAppointment')}</button>}
      </PageHead>

      <section className="sheet" aria-label="Calendar">
        <header className="sheet-head">
          <div className="flex min-w-0 items-center gap-1 max-md:w-full">
            <button type="button" onClick={() => step(-1)} className="btn btn-quiet btn-icon -ml-2" aria-label={`Previous ${view}`} data-tip={`Previous ${view}`}>{Icons.chevronLeft}</button>
            <button type="button" onClick={() => step(1)} className="btn btn-quiet btn-icon" aria-label={`Next ${view}`} data-tip={`Next ${view}`}>{Icons.chevronRight}</button>
            <h2 aria-live="polite" className="ml-1 min-w-0">{heading}</h2>
            {!showsToday && <button type="button" onClick={() => setSelectedDate(today)} className="btn btn-sm ml-2 max-md:ml-auto">{Icons.today}{t('appointments.today')}</button>}
          </div>
          <div className="sheet-actions max-md:flex-wrap">
            <input type="date" aria-label="Go to a date" value={selectedDate} onChange={event => setSelectedDate(event.target.value || today)} className="input !w-auto max-md:flex-1" />
            {doctors.isPending && <span aria-hidden="true" className="skeleton h-[38px] w-[132px] max-md:hidden" />}
            {doctorNames.length > 1 && !doctors.isPending && (
              <select aria-label={t('appointments.doctor')} value={doctorId ?? ''} onChange={event => setPickedDoctor(Number(event.target.value) || null)} className="input !w-auto max-md:flex-1">
                <option value="">All doctors</option>
                {doctorNames.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            <div className="max-md:w-full max-md:[&_.segment]:flex max-md:[&_button]:flex-1">
              <Segment label="Show" value={view} onChange={setView} items={[{ key: 'day', label: 'Day' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }]} />
            </div>
          </div>
        </header>

        {view === 'day' && closedToday && <Notice tone="warn" role="status" className="mx-5 mb-3">Clinic closed: {closedToday}. Existing appointments remain visible for rescheduling.</Notice>}
        {closures.isError && <LoadError what="clinic holidays" onRetry={() => void closures.refetch()} className="mb-3" />}
        {doctors.isError && <LoadError what="the list of doctors" onRetry={() => void doctors.refetch()} className="mb-3" />}
        {bills.state === 'failed' && <LoadError what="bills" onRetry={bills.retry} className="mb-3" />}
        {appointments.isError && appointments.data && <LoadError what="the latest changes. This calendar may be out of date" onRetry={() => void appointments.refetch()} className="mb-3" />}
        {settings.isError && <LoadError what="opening hours, so free times are missing" onRetry={() => void settings.refetch()} className="mb-3" />}
        {settings.isSuccess && !slots.length && view !== 'month' && <Notice className="mx-5 mb-3">Opening hours are not set, so free times are not shown.</Notice>}
        {all.length >= API_LIMIT && <Notice tone="warn" role="status" className="mx-5 mb-3">Only the first {API_LIMIT} appointments of this {view} could be loaded. Open a single day to see all of them.</Notice>}

        {appointments.isError && !appointments.data ? <LoadError what="appointments" onRetry={() => void appointments.refetch()} />
          : calendar()}
      </section>

      {openId && !bills.isOpen && <AppointmentDialog key={openId} id={openId} listed={all.find(row => row.id === openId)} desk={desk} doctors={doctorNames} statuses={statuses} closures={closures.data} onClose={() => setOpenId(null)} />}
      {opened && canBook && (
        <BookingDialog key={opened.isWalkin ? 'walkin' : 'book'} isWalkin={opened.isWalkin} suggested={suggestBooking(opened)} presetPatientId={(!booking && Number(searchParams.get('patient_id'))) || undefined}
          doctors={doctors} types={types} statuses={statuses} closures={closures.data} onClose={closeBooking} />
      )}
      {bills.dialogs}
    </div>
  )
}
