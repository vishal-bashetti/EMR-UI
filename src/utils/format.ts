import type { Patient } from '../types'

/** Follows the language picked in the app, not the computer's region. */
const locale = () => {
  try { return localStorage.getItem('i18nextLng')?.startsWith('kn') ? 'kn-IN-u-nu-latn' : 'en-GB' } catch { return 'en-GB' }
}
type When = string | number | Date | null | undefined

const parse = (value: When) => {
  if (value === null || value === undefined || value === '') return null
  // A plain date means that day here, not midnight in London.
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
/** The server writes the moment something was saved in UTC, without saying so. Booked times are local and must not go through this. */
export const utc = (value?: string | null) => value && /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value) ? `${value}Z` : value ?? ''

const format = (value: When, options: Intl.DateTimeFormatOptions, fallback = '—') =>
  parse(value)?.toLocaleString(locale(), options) ?? fallback

/** 24 Dec 2026 */
export const fmtDate = (value: When, fallback?: string) => format(value, { day: 'numeric', month: 'short', year: 'numeric' }, fallback)
/** 24 Dec */
export const fmtShortDate = (value: When, fallback?: string) => format(value, { day: 'numeric', month: 'short' }, fallback)
/** Thursday 24 December, with the year when it is not this one */
export const fmtDay = (value: When) =>
  format(value, { weekday: 'long', day: 'numeric', month: 'long', year: parse(value)?.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).replace(',', '')
/** 10:30 */
export const fmtTime = (value: When, fallback?: string) => format(value, { hour: '2-digit', minute: '2-digit', hour12: false }, fallback)
/** 24 Dec 2026, 10:30 */
export const fmtDateTime = (value: When, fallback?: string) => format(value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }, fallback)
/** ₹1,200 */
export const fmtMoney = (value: number | null | undefined) =>
  `₹${(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(value ?? 0) ? 0 : 2 })}`

export const ageOf = (dob?: string | null, on = new Date()) => {
  const born = parse(dob)
  if (!born) return null
  const beforeBirthday = on.getMonth() < born.getMonth() || (on.getMonth() === born.getMonth() && on.getDate() < born.getDate())
  return on.getFullYear() - born.getFullYear() - (beforeBirthday ? 1 : 0)
}
/** 54 F */
export const ageSex = (patient?: Pick<Patient, 'dob' | 'gender'> | null) =>
  [ageOf(patient?.dob), patient?.gender ? patient.gender[0].toUpperCase() : null].filter(value => value !== null).join(' ')

export const patientName = (patient?: Pick<Patient, 'first_name' | 'last_name'> | null, fallback = 'Unnamed patient') =>
  [patient?.first_name, patient?.last_name].filter(Boolean).join(' ') || fallback

/** The API only knows the sign-in name, so "meera.rao" is shown as "Meera Rao". */
export const personName = (username?: string | null, fallback = 'Doctor') =>
  username ? username.split(/[._\s-]+/).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(' ') : fallback

/** "3 days", "1 day" */
export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
