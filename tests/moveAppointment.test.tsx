// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ToastContainer } from 'react-toastify'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../src/i18n'
import type { Appointment, AppointmentMove, User } from '../src/types'
import AppointmentsPage from '../src/pages/AppointmentsPage'
import { localDate } from '../src/utils/workflow'

/* Moving a patient to another doctor, by dragging and with the form. The "server" here is a list that really changes. */

const server = vi.hoisted(() => ({ me: undefined as User | undefined, rows: [] as Appointment[], move: vi.fn() }))
const person = (id: number, username: string, role: string, permissions: string[] = [], more: Partial<User> = {}): User => ({ id, username, email: '', is_active: true, role_id: id, role: { id, name: role, permissions: permissions.map((name, index) => ({ id: index, name, description: null })) }, ...more })
const doctors = [person(2, 'meera.rao', 'Doctor'), person(3, 'arvind.shenoy', 'Doctor'), person(4, 'left.clinic', 'Doctor', [], { is_active: false })]

vi.mock('../src/hooks/useUsers', async () => {
  const { useQuery } = await import('@tanstack/react-query')
  return { useMe: () => ({ data: server.me, isPending: false }), useDoctors: () => useQuery({ queryKey: ['doctors'], queryFn: async () => doctors }) }
})
vi.mock('../src/hooks/useSettings', () => ({ useSettings: () => ({ data: { start_time: '09:00', end_time: '12:00', slot_duration_minutes: '30' }, isPending: false, isSuccess: true, isError: false }), useClinic: () => ({ data: undefined }) }))
// Only the clinic's holidays are still asked for in this way.
vi.mock('../src/api/axios', () => ({ default: { get: async () => ({ data: { weekly_days_off: [], holidays: [] } }) } }))
vi.mock('../src/api/billing', () => ({ getInvoices: async () => [], createInvoice: vi.fn(), updateInvoiceStatus: vi.fn(), suggestBill: vi.fn(), searchInvoiceItems: async () => [] }))
vi.mock('../src/api/appointments', () => ({
  getAppointments: async () => server.rows, getAppointment: async (id: number) => server.rows.find(row => row.id === id),
  getAppointmentStatuses: async () => [], getAppointmentTypes: async () => [], moveAppointment: server.move,
  createAppointment: vi.fn(), updateAppointment: vi.fn(), updateAppointmentStatus: vi.fn(), deleteAppointment: vi.fn(), createAppointmentStatus: vi.fn(),
}))

const day = localDate()
const row = (id: number, first: string, doctor_id: number, time: string, more: Partial<Appointment> = {}): Appointment => ({
  id, patient_id: id * 10, doctor_id, doctor: doctors.find(doctor => doctor.id === doctor_id), appointment_type_id: null, appointment_time: `${day}T${time}:00`, status: 'Waiting', token_number: String(id),
  patient: { id: id * 10, first_name: first, last_name: 'Madeup', dob: '1990-01-01', gender: 'Other', contact_number: '5550000', email: null, blood_group: null, emergency_contact: null, emergency_phone: null, address: null, language: null, is_active: 1, opd_number: `TEST-${id}` },
  ...more,
})
const desk = person(5, 'front.desk', 'Frontdesk', ['view_appointments', 'manage_appointments', 'view_patients'])

/** The calendar table; the same patients are also in the list for phones. */
const open = async (me = desk) => {
  server.me = me
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><ToastContainer /><MemoryRouter initialEntries={['/appointments']}><AppointmentsPage /></MemoryRouter></QueryClientProvider>)
  const table = await screen.findByRole('table')
  await within(table).findByRole('button', { name: /Asha Madeup/ })
  return table
}
const block = (table: HTMLElement, first: string) => within(table).getByRole('button', { name: `${first} Madeup` }).closest<HTMLElement>('div.rounded-md')!
const placeOf = (table: HTMLElement, first: string) => {
  const cell = within(table).getByRole('button', { name: `${first} Madeup` }).closest('td')!
  return `${cell.closest('tr')!.querySelector('th')!.textContent!.slice(0, 5)} column ${cell.cellIndex}`
}
const hasGrip = (table: HTMLElement, first: string) => !!block(table, first).querySelector('[data-tip^="Drag"]')
const cell = (table: HTMLElement, time: string, column: number) => [...table.querySelectorAll('tbody tr')].find(line => line.querySelector('th')!.textContent!.startsWith(time))!.querySelectorAll('td')[column - 1]
const drag = async (table: HTMLElement, first: string, to: Element | null, { release = true } = {}) => {
  document.elementFromPoint = () => to
  const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }
  fireEvent.pointerDown(block(table, first), { ...mouse, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(window, { ...mouse, clientX: 200, clientY: 10 })
  await waitFor(() => expect(document.querySelector('.drag-label')).toBeTruthy())
  if (release) fireEvent.pointerUp(window, { ...mouse, clientX: 200, clientY: 10 })
}

beforeEach(() => {
  Element.prototype.scrollBy = vi.fn() as typeof Element.prototype.scrollBy
  server.rows = [row(1, 'Asha', 2, '10:30'), row(2, 'Bela', 2, '11:00', { encounter_id: 7 }), row(3, 'Chitra', 3, '09:30', { status: 'Cancelled' }), row(4, 'Dev', 3, '11:00'), row(5, 'Esha', 4, '09:00')]
  server.move.mockReset().mockImplementation(async (id: number, to: AppointmentMove) => {
    server.rows = server.rows.map(item => item.id === id ? { ...item, ...to, doctor: doctors.find(doctor => doctor.id === (to.doctor_id ?? item.doctor_id)) } : item)
    return server.rows.find(item => item.id === id)
  })
})
afterEach(cleanup)

describe('dragging a patient to another doctor', () => {
  it('keeps the time, says where, and can be undone', async () => {
    const table = await open()
    expect(placeOf(table, 'Asha')).toBe('10:30 column 1')
    await drag(table, 'Asha', cell(table, '10:30', 2), { release: false })
    await waitFor(() => expect(document.querySelector('.drag-label')!.textContent).toBe('Asha MadeupMove to Dr. Arvind Shenoy, 10:30'))
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 10 })
    await waitFor(() => expect(server.move).toHaveBeenCalledWith(1, { doctor_id: 3 }))
    await waitFor(() => expect(placeOf(table, 'Asha')).toBe('10:30 column 2'))
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(server.move).toHaveBeenLastCalledWith(1, { doctor_id: 2 })
    await waitFor(() => expect(placeOf(table, 'Asha')).toBe('10:30 column 1'))
  })

  it('takes the time of the row it is dropped on, and warns when someone is there already', async () => {
    const table = await open()
    await drag(table, 'Asha', cell(table, '11:00', 2), { release: false })
    await waitFor(() => expect(document.querySelector('.drag-label')!.textContent).toContain('1 already booked then'))
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 10 })
    await waitFor(() => expect(server.move).toHaveBeenCalledWith(1, { doctor_id: 3, appointment_time: `${day}T11:00:00` }))
  })

  it('goes back when the server says no, with the reason', async () => {
    server.move.mockRejectedValue(Object.assign(new Error(), { isAxiosError: true, response: { status: 409, data: { detail: 'The consultation has already started.' } } }))
    const table = await open()
    await drag(table, 'Asha', cell(table, '10:30', 2))
    expect(await screen.findByText('Asha Madeup was not moved. The consultation has already started.')).toBeTruthy()
    await waitFor(() => expect(placeOf(table, 'Asha')).toBe('10:30 column 1'))
  })

  it('changes nothing after Escape, in its own place, outside the calendar, or on a doctor who has left', async () => {
    const table = await open()
    await drag(table, 'Asha', cell(table, '10:30', 2), { release: false })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.drag-label')).toBeNull())
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 10 })
    for (const place of [cell(table, '10:30', 1), document.body, cell(table, '10:30', 3)]) await drag(table, 'Asha', place)
    expect(server.move).not.toHaveBeenCalled()
  })

  it('is offered only for patients who can still move, and only to people who manage appointments', async () => {
    const table = await open()
    expect(['Asha', 'Bela', 'Chitra', 'Dev', 'Esha'].filter(name => hasGrip(table, name))).toEqual(['Asha', 'Dev', 'Esha'])
    cleanup()
    const forDoctor = await open(person(2, 'meera.rao', 'Doctor', ['view_appointments', 'view_patients', 'manage_clinical']))
    expect(forDoctor.querySelector('[data-tip^="Drag"]')).toBeNull()
  })
})

describe('the same with the form', () => {
  it('sends only what was changed', async () => {
    const table = await open()
    await userEvent.click(within(table).getByRole('button', { name: 'Asha Madeup' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
    await userEvent.selectOptions(within(screen.getByRole('dialog')).getByRole('combobox', { name: /Doctor/ }), 'Dr. Arvind Shenoy')
    await userEvent.click(screen.getByRole('button', { name: 'Move appointment' }))
    await waitFor(() => expect(server.move).toHaveBeenCalledWith(1, { doctor_id: 3 }))
  })

  it('keeps the doctor once the consultation has started', async () => {
    const table = await open()
    await userEvent.click(within(table).getByRole('button', { name: 'Bela Madeup' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
    expect(within(screen.getByRole('dialog')).getByRole('combobox', { name: /Doctor/ })).toHaveProperty('disabled', true)
    expect(screen.getByText('The consultation has started, so the doctor stays the same.')).toBeTruthy()
  })
})
