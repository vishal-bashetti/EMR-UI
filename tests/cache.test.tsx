// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { Appointment, AppointmentsQuery, Patient, User } from '../src/types'
import { cachedAppointments, cachedPatient, findAppointment, patchAppointment } from '../src/utils/queryCache'
import { useAppointments, useUpdateAppointmentStatus } from '../src/hooks/useAppointments'
import { forget, remember, remembered } from '../src/utils/remember'
import { atFrontDesk } from '../src/utils/workflow'
import useAuthStore from '../src/store/authStore'
import { Tabs } from '../src/components/ui'

const mocks = vi.hoisted(() => ({ appointments: vi.fn(), status: vi.fn() }))
vi.mock('../src/api/appointments', () => ({ getAppointments: mocks.appointments, updateAppointmentStatus: mocks.status }))

const patient = (id: number): Patient => ({ id, first_name: 'Madeup', last_name: `Person ${id}`, dob: null, gender: 'Other', contact_number: '5550000', email: null, blood_group: null, emergency_contact: null, emergency_phone: null, address: null, language: null, is_active: 1 })
const row = (id: number, day: string, doctor_id = 1, status = 'Scheduled'): Appointment => ({ id, patient_id: id * 10, doctor_id, appointment_type_id: null, appointment_time: `${day}T10:00:00`, status, patient: patient(id * 10) })
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
const ids = (rows?: Appointment[]) => rows?.map(item => item.id)

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
beforeEach(() => { client = newClient(); mocks.appointments.mockReset().mockResolvedValue([]); mocks.status.mockReset() })
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })

const week: AppointmentsQuery = { start_date: '2026-03-02', end_date: '2026-03-08' }
const weekRows = [row(1, '2026-03-02'), row(2, '2026-03-04'), row(3, '2026-03-04', 2), row(4, '2026-03-08')]

describe('appointments that are already in the app', () => {
  it('takes a day out of the week, also when the day is the first or the last', () => {
    client.setQueryData(['appointments', week], weekRows)
    expect(ids(cachedAppointments(client, { appointment_date: '2026-03-04' }))).toEqual([2, 3])
    expect(ids(cachedAppointments(client, { start_date: '2026-03-02', end_date: '2026-03-02' }))).toEqual([1])
    expect(ids(cachedAppointments(client, { appointment_date: '2026-03-08' }))).toEqual([4])
    // Known to be empty, which is not the same as not known.
    expect(cachedAppointments(client, { appointment_date: '2026-03-05' })).toEqual([])
  })
  it('does not answer for a day outside of what it has', () => {
    client.setQueryData(['appointments', week], weekRows)
    expect(cachedAppointments(client, { appointment_date: '2026-03-09' })).toBeUndefined()
    expect(cachedAppointments(client, { start_date: '2026-03-04', end_date: '2026-03-10' })).toBeUndefined()
    expect(cachedAppointments(client, undefined)).toBeUndefined()
  })
  it("takes a doctor's day out of everybody's, never the other way round", () => {
    client.setQueryData(['appointments', week], weekRows)
    expect(ids(cachedAppointments(client, { appointment_date: '2026-03-04', doctor_id: 2, limit: 1000 }))).toEqual([3])
    client = newClient()
    client.setQueryData(['appointments', { appointment_date: '2026-03-04', doctor_id: 2, limit: 1000 }], [weekRows[2]])
    expect(cachedAppointments(client, { appointment_date: '2026-03-04' })).toBeUndefined()
    expect(cachedAppointments(client, { appointment_date: '2026-03-04', doctor_id: 1 })).toBeUndefined()
    expect(ids(cachedAppointments(client, { appointment_date: '2026-03-04', doctor_id: 2 }))).toEqual([3])
  })
  it('does not use a list that may have been cut off', () => {
    client.setQueryData(['appointments', { ...week, limit: 4 }], weekRows)
    expect(cachedAppointments(client, { appointment_date: '2026-03-04' })).toBeUndefined()
    client = newClient()
    client.setQueryData(['appointments', week], Array.from({ length: 500 }, (_, index) => row(index + 1, '2026-03-04')))
    expect(cachedAppointments(client, { appointment_date: '2026-03-04' })).toBeUndefined()
  })
  it('does not use a list that was searched or filtered', () => {
    client.setQueryData(['appointments', { ...week, status: 'Waiting' }], [weekRows[1]])
    client.setQueryData(['appointments', { ...week, search: 'madeup' }], [weekRows[1]])
    client.setQueryData(['appointments', { patient_id: 20 }], [weekRows[1]])
    expect(cachedAppointments(client, { appointment_date: '2026-03-04' })).toBeUndefined()
  })
  it('prefers the newest of two lists', () => {
    client.setQueryData(['appointments', week], weekRows, { updatedAt: 1000 })
    client.setQueryData(['appointments', 'consultations', '2026-03-04'], [row(9, '2026-03-04')], { updatedAt: 2000 })
    expect(ids(cachedAppointments(client, { appointment_date: '2026-03-04' }))).toEqual([9])
  })
  it('shows the day from the week at once and still asks the server', async () => {
    client.setQueryData(['appointments', week], weekRows)
    mocks.appointments.mockResolvedValue([row(2, '2026-03-04'), row(5, '2026-03-04')])
    const { result } = renderHook(() => useAppointments({ appointment_date: '2026-03-04' }), { wrapper })
    expect(ids(result.current.data)).toEqual([2, 3])
    await waitFor(() => expect(ids(result.current.data)).toEqual([2, 5]))
    expect(mocks.appointments).toHaveBeenCalledWith({ appointment_date: '2026-03-04' })
  })
  it('finds the right patient in a list or an appointment, and nobody when there is none', () => {
    client.setQueryData(['patients', 'made'], [patient(7)])
    client.setQueryData(['patients', 8, 'summary'], { id: 8, text: 'not a patient record' })
    client.setQueryData(['appointments', week], weekRows)
    expect(cachedPatient(client, 7)?.last_name).toBe('Person 7')
    expect(cachedPatient(client, 40)?.last_name).toBe('Person 40')
    expect(cachedPatient(client, 8)).toBeUndefined()
    expect(cachedPatient(client, undefined)).toBeUndefined()
  })
  it('changes one appointment everywhere and leaves the others alone', () => {
    client.setQueryData(['appointments', week], weekRows)
    client.setQueryData(['appointments', { appointment_date: '2026-03-04' }], weekRows.slice(1, 3))
    client.setQueryData(['appointment', 2], weekRows[1])
    patchAppointment(client, 2, { status: 'Waiting' })
    expect(client.getQueryData<Appointment[]>(['appointments', week])!.map(item => item.status)).toEqual(['Scheduled', 'Waiting', 'Scheduled', 'Scheduled'])
    expect(client.getQueryData<Appointment[]>(['appointments', { appointment_date: '2026-03-04' }])!.map(item => item.status)).toEqual(['Waiting', 'Scheduled'])
    expect(client.getQueryData<Appointment>(['appointment', 2])!.status).toBe('Waiting')
    expect(findAppointment(client, 2)?.status).toBe('Waiting')
    // Nothing is made up for an appointment that was never loaded.
    patchAppointment(client, 77, { status: 'Waiting' })
    expect(client.getQueryData(['appointment', 77])).toBeUndefined()
  })
})

describe('changing the status of an appointment', () => {
  const day = { appointment_date: '2026-03-04' }
  const status = (id: number) => client.getQueryData<Appointment[]>(['appointments', day])!.find(item => item.id === id)!.status
  const setUp = () => {
    client.setQueryData(['appointments', day], weekRows.slice(1, 3))
    return renderHook(() => useUpdateAppointmentStatus(), { wrapper }).result
  }

  it('shows at once, before the server has answered, and asks for fresh lists afterwards', async () => {
    let answer: (value: Appointment) => void = () => undefined
    mocks.status.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    const change = setUp()
    act(() => change.current.mutate({ id: 2, status: 'Waiting' }))
    await waitFor(() => expect(status(2)).toBe('Waiting'))
    expect(status(3)).toBe('Scheduled')
    await waitFor(() => expect(mocks.status).toHaveBeenCalledWith(2, 'Waiting'))
    expect(change.current.isSuccess).toBe(false)
    answer(row(2, '2026-03-04', 1, 'Waiting'))
    await waitFor(() => expect(change.current.isSuccess).toBe(true))
    expect(status(2)).toBe('Waiting')
    expect(client.getQueryState(['appointments', day])!.isInvalidated).toBe(true)
  })
  it('goes back to what it was when the server says no, and only for that appointment', async () => {
    mocks.status.mockRejectedValue(new Error('refused'))
    const change = setUp()
    const failed = act(() => change.current.mutateAsync({ id: 2, status: 'Waiting' }).then(() => 'saved', () => 'refused'))
    expect(await failed).toBe('refused')
    expect(status(2)).toBe('Scheduled')
    expect(status(3)).toBe('Scheduled')
    expect(client.getQueryState(['appointments', day])!.isInvalidated).toBe(true)
  })
  it('is not undone by an older list that was still on its way', async () => {
    let old: (rows: Appointment[]) => void = () => undefined
    mocks.appointments.mockImplementationOnce(() => new Promise(resolve => { old = resolve })).mockResolvedValue([row(2, '2026-03-04', 1, 'Waiting')])
    mocks.status.mockResolvedValue(row(2, '2026-03-04', 1, 'Waiting'))
    client.setQueryData(['appointments', day], weekRows.slice(1, 3), { updatedAt: 1 })
    const { result } = renderHook(() => ({ list: useAppointments(day), change: useUpdateAppointmentStatus() }), { wrapper })
    await waitFor(() => expect(mocks.appointments).toHaveBeenCalledTimes(1))
    act(() => result.current.change.mutate({ id: 2, status: 'Waiting' }))
    await waitFor(() => expect(status(2)).toBe('Waiting'))
    await act(async () => { old(weekRows.slice(1, 3)) })
    expect(status(2)).toBe('Waiting')
    await waitFor(() => expect(result.current.change.isSuccess).toBe(true))
    expect(result.current.list.data![0].status).toBe('Waiting')
  })
})

describe('what is kept for the next reload', () => {
  const signIn = (sub: string) => localStorage.setItem('access_token', `head.${btoa(JSON.stringify({ sub }))}.sign`)
  it('comes back only for the same person', () => {
    signIn('person-a')
    expect(remember('me', { username: 'person-a' })).toEqual({ username: 'person-a' })
    expect(remembered('me')).toEqual({ username: 'person-a' })
    signIn('person-b')
    expect(remembered('me')).toBeUndefined()
    signIn('person-a')
    expect(remembered('me')).toEqual({ username: 'person-a' })
  })
  it('gives nothing when nobody is signed in, or when the token cannot be read', () => {
    remember('clinic', { name: 'Test Clinic' })
    expect(remembered('clinic')).toBeUndefined()
    signIn('person-a')
    expect(remembered('clinic')).toBeUndefined()
    localStorage.setItem('access_token', 'broken')
    remember('clinic', { name: 'Test Clinic' })
    expect(remembered('clinic')).toBeUndefined()
  })
  it('is gone after signing out, also when the same person signs in again', () => {
    signIn('person-a')
    remember('me', { username: 'person-a' }); remember('clinic', { name: 'Test Clinic' })
    useAuthStore.getState().logout()
    expect(sessionStorage.length).toBe(0)
    signIn('person-a')
    expect(remembered('me')).toBeUndefined()
    expect(remembered('clinic')).toBeUndefined()
  })
  it('survives a damaged entry', () => {
    signIn('person-a')
    sessionStorage.setItem('emr-me', '{not json')
    expect(remembered('me')).toBeUndefined()
    forget()
    expect(sessionStorage.getItem('emr-me')).toBeNull()
  })
})

describe('who works at the front desk', () => {
  const person = (name: string, ...permissions: string[]): User => ({ id: 1, username: 'x', email: '', is_active: true, role_id: 1, role: { id: 1, name, permissions: permissions.map((permission, id) => ({ id, name: permission, description: null })) } })
  it.each([
    ['Frontdesk', ['manage_billing', 'view_billing'], true],
    ['Front Desk', ['manage_clinical', 'manage_billing'], true],
    ['front-desk', [], true],
    ['Reception', [], true],
    [' Receptionist ', [], true],
    ['Cashier', ['manage_billing'], true],
    ['Doctor', ['manage_clinical', 'manage_billing'], false],
    ['Doctor', ['manage_clinical'], false],
    ['Pharmacist', ['view_pharmacy'], false],
    ['Admin', [], false],
  ])('%s with %j: %s', (name, permissions, expected) => {
    expect(atFrontDesk(person(name, ...permissions))).toBe(expected)
  })
  it('is nobody while it is not known who is signed in', () => expect(atFrontDesk(undefined)).toBe(false))
})

describe('numbers on tabs', () => {
  it('has no readable 0 while the number is not known, and a real 0 when it is', () => {
    const tabs = (count: number | null) => <Tabs label="Show" value="all" onChange={() => undefined} items={[{ key: 'all', label: 'All', count }, { key: 'plain', label: 'Plain' }]} />
    const view = render(tabs(null))
    // By name, so what is hidden from a screen reader does not count.
    expect(screen.getByRole('button', { name: 'All' })).toBeTruthy()
    // It only keeps the place free: whoever looks must not read a 0 either.
    const keeper = screen.queryByText('0')
    if (keeper) { expect(keeper.getAttribute('aria-hidden')).toBe('true'); expect(keeper.className).toMatch(/\b(opacity-0|invisible)\b/) }
    view.rerender(tabs(0))
    expect(screen.getByRole('button', { name: /^All\s*0$/ })).toBeTruthy()
    view.rerender(tabs(12))
    expect(screen.getByRole('button', { name: /^All\s*12$/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Plain' })).toBeTruthy()
  })
})
