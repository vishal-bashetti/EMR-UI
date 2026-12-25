/* Answers that are already in the app: shown at once while the server is asked again.
   Only the right patient and the right day are ever taken, never "the one before". */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { localDate } from './workflow'
import type { Appointment, AppointmentsQuery, Patient } from '../types'

/** The patient as last seen in a list, a search or an appointment. */
export function cachedPatient(client: QueryClient, id?: number): Patient | undefined {
  if (!id) return undefined
  for (const [, data] of client.getQueriesData<unknown>({ queryKey: ['patients'] })) {
    const found = Array.isArray(data) ? (data as Patient[]).find(patient => patient.id === id) : (data as Patient | undefined)?.id === id ? data as Patient : undefined
    // The AI summary is stored under the same key and also has an id.
    if (found && 'first_name' in found) return found
  }
  for (const [, data] of client.getQueriesData<unknown>({ queryKey: ['appointments'] })) {
    const found = Array.isArray(data) ? (data as Appointment[]).find(row => row.patient?.id === id)?.patient : undefined
    if (found) return found
  }
  return undefined
}

/** The API sends at most this many appointments when nothing else is asked for, so a longer list may be cut. */
const MOST_ROWS = 500

/** Which days, and whose, a stored list of appointments covers. Null when it was narrowed down in another way. */
function daysOf(params: unknown): { from: string; to: string; doctor?: number; most: number } | null {
  const { appointment_date, start_date, end_date, doctor_id, limit, ...rest } = (params ?? {}) as AppointmentsQuery
  const from = appointment_date ?? start_date, to = appointment_date ?? end_date
  if (!from || !to || Object.values(rest).some(value => value !== undefined)) return null
  return { from, to, doctor: doctor_id, most: limit ?? MOST_ROWS }
}

/** The same days out of a longer list: a day from the week, a doctor's day from everybody's. */
export function cachedAppointments(client: QueryClient, params?: AppointmentsQuery): Appointment[] | undefined {
  const wanted = daysOf(params)
  if (!wanted) return undefined
  const lists = client.getQueryCache().findAll({ queryKey: ['appointments'] })
    .filter(query => Array.isArray(query.state.data))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
  for (const query of lists) {
    const key: QueryKey = query.queryKey, rows = query.state.data as Appointment[]
    const has = key[1] === 'consultations' ? { from: String(key[2]), to: String(key[2]), doctor: undefined, most: Infinity } : daysOf(key[1])
    if (!has || has.from > wanted.from || has.to < wanted.to || rows.length >= has.most || (has.doctor !== undefined && has.doctor !== wanted.doctor)) continue
    return rows.filter(row => {
      const day = localDate(new Date(row.appointment_time))
      return day >= wanted.from && day <= wanted.to && (wanted.doctor === undefined || row.doctor_id === wanted.doctor)
    })
  }
  return undefined
}

/** Changes one appointment in every list that has it. */
export function patchAppointment(client: QueryClient, id: number, change: Partial<Appointment>) {
  client.setQueriesData<unknown>({ queryKey: ['appointments'] }, (rows: unknown) =>
    Array.isArray(rows) && rows.some(row => row.id === id) ? rows.map(row => row.id === id ? { ...row, ...change } : row) : rows)
  client.setQueryData<Appointment>(['appointment', id], row => row && { ...row, ...change })
}

export const findAppointment = (client: QueryClient, id: number) =>
  client.getQueriesData<unknown>({ queryKey: ['appointments'] }).flatMap(([, rows]) => Array.isArray(rows) ? rows as Appointment[] : []).find(row => row.id === id)
