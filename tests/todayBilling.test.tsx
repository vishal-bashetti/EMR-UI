// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../src/i18n'
import type { Appointment, Invoice, InvoiceInput, User } from '../src/types'
import TodayPage from '../src/pages/TodayPage'
import { localDate } from '../src/utils/workflow'

/* Who may do what with a patient on Today. The translations are the real ones, so the names are what people read. */

const mocks = vi.hoisted(() => ({
  me: undefined as User | undefined,
  appointments: vi.fn(), status: vi.fn(), invoices: vi.fn(), createInvoice: vi.fn(), pay: vi.fn(), suggest: vi.fn(),
}))
vi.mock('../src/hooks/useUsers', () => ({ useMe: () => ({ data: mocks.me, isPending: false }) }))
vi.mock('../src/api/axios', () => ({ default: { get: async () => ({ data: [] }) } }))
vi.mock('../src/api/appointments', () => ({ getAppointments: mocks.appointments, updateAppointmentStatus: mocks.status }))
vi.mock('../src/api/billing', () => ({ getInvoices: mocks.invoices, createInvoice: mocks.createInvoice, updateInvoiceStatus: mocks.pay, suggestBill: mocks.suggest, searchInvoiceItems: async () => [] }))
vi.mock('../src/api/patients', () => ({ getPatients: async () => [] }))
vi.mock('../src/api/clinicalHistory', () => ({ getAllergies: async () => [] }))
vi.mock('../src/api/patientBrain', () => ({ getClinicAttentionQueue: async () => ({ scanned_patients: 0, needs_decision: [], needs_attention: [] }) }))
vi.mock('../src/components/DoctorAttentionQueueModal', () => ({ DoctorAttentionQueueModal: () => null }))

const user = (name: string, permissions: string[]): User => ({ id: 2, username: 'test.person', email: '', is_active: true, role_id: 2, role: { id: 2, name, permissions: permissions.map((permission, id) => ({ id, name: permission, description: null })) } })
const frontDesk = user('Frontdesk', ['manage_patients', 'view_patients', 'manage_appointments', 'view_appointments', 'manage_billing', 'view_billing', 'view_dashboard'])
const doctor = user('Doctor', ['view_patients', 'manage_appointments', 'view_appointments', 'manage_clinical', 'view_clinical', 'view_dashboard'])

const names: Record<number, string> = { 1: 'Asha', 2: 'Bela', 3: 'Chitra', 4: 'Dev', 5: 'Esha' }
const row = (id: number, status: string, more: Partial<Appointment> = {}): Appointment => ({
  id, patient_id: id * 10, doctor_id: 2, appointment_type_id: null, appointment_time: `${localDate()}T0${id + 1}:00:00`, status, token_number: String(id),
  patient: { id: id * 10, first_name: names[id], last_name: 'Madeup', dob: '1990-01-01', gender: 'Other', contact_number: '5550000', email: null, blood_group: null, emergency_contact: null, emergency_phone: null, address: null, language: null, is_active: 1, opd_number: `TEST-${id}` },
  ...more,
})
const bill = (id: number, amount: number, status: string, more: Partial<Invoice> = {}): Invoice => ({ id, patient_id: 10, amount, status, payment_mode: 'Cash', created_at: '', ...more })

function open(me: User) {
  mocks.me = me
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/today']}><TodayPage /></MemoryRouter></QueryClientProvider>)
}
/** The line of one patient in the list, once it is there. */
const lineOf = async (first: string) => within(await screen.findByRole('row', { name: new RegExp(`${first} Madeup`) }))
const never = () => new Promise<never>(() => undefined)

beforeEach(() => {
  mocks.appointments.mockReset().mockResolvedValue([])
  mocks.status.mockReset(); mocks.createInvoice.mockReset(); mocks.pay.mockReset()
  mocks.invoices.mockReset().mockResolvedValue([])
  mocks.suggest.mockReset().mockResolvedValue({ appointment_id: 1, patient_id: 10, items: [{ service_name: 'Consultation', quantity: 1, unit_price: 500, total_price: 500 }], total_amount: 500 })
})
afterEach(cleanup)

describe('Today at the front desk', () => {
  it('offers the bill and never the consultation or the chart button', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Scheduled'), row(2, 'Waiting'), row(3, 'Ongoing', { encounter_id: 7 }), row(4, 'Completed')])
    open(frontDesk)
    for (const name of ['Asha', 'Bela', 'Chitra', 'Dev']) {
      expect((await screen.findByRole('button', { name: `Create bill for ${name} Madeup` })).textContent).toContain('Create bill')
    }
    expect(screen.getByRole('button', { name: 'Check in Asha Madeup' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /^(Start|Resume)/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /^(Chart|Open (the )?chart)/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New consultation' })).toBeNull()
    // The record is still one press away, through the name.
    expect(screen.getByRole('link', { name: 'Asha Madeup' }).getAttribute('href')).toBe('/patients/10')
  })

  it('stays the same when the clinic gave the role more rights', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    open(user('Front Desk', [...frontDesk.role!.permissions!.map(permission => permission.name), 'manage_clinical', 'view_clinical']))
    expect(await screen.findByRole('button', { name: 'Create bill for Asha Madeup' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /^(Start|Resume)/ })).toBeNull()
  })

  it('collects an open bill, shows a paid one, and asks nothing for a visit that did not happen', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting'), row(2, 'Completed'), row(3, 'Cancelled'), row(4, 'No Show'), row(5, 'Waiting')])
    mocks.invoices.mockResolvedValue([
      bill(71, 1250, 'Pending', { patient_id: 10, appointment_id: 1 }),
      bill(72, 500, 'Paid', { patient_id: 20, appointment_id: 2 }),
      bill(73, 900, 'Cancelled', { patient_id: 50, appointment_id: 5 }),
    ])
    open(frontDesk)
    expect((await screen.findByRole('button', { name: 'Collect ₹1,250 from Asha Madeup' })).textContent).toContain('Collect ₹1,250')
    expect((await lineOf('Asha')).queryByRole('button', { name: /Create bill/ })).toBeNull()

    const paid = await lineOf('Bela')
    expect(paid.getByText('₹500 paid')).toBeTruthy()
    expect(paid.queryByRole('button')).toBeNull()

    expect((await lineOf('Chitra')).queryByRole('button')).toBeNull()
    expect((await lineOf('Dev')).queryByRole('button')).toBeNull()
    // A cancelled bill does not count: this visit still needs one.
    expect((await lineOf('Esha')).getByRole('button', { name: 'Create bill for Esha Madeup' })).toBeTruthy()
  })

  it('counts a bill of the same day that names no appointment, but not one of another visit', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting'), row(2, 'Waiting')])
    mocks.invoices.mockResolvedValue([bill(71, 300, 'Pending', { patient_id: 10 }), bill(72, 400, 'Pending', { patient_id: 20, appointment_id: 99 })])
    open(frontDesk)
    expect(await screen.findByRole('button', { name: 'Collect ₹300 from Asha Madeup' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create bill for Bela Madeup' })).toBeTruthy()
  })

  it('does not offer a bill while it is not known whether there is one', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    mocks.invoices.mockImplementation(never)
    open(frontDesk)
    await lineOf('Asha')
    expect(mocks.invoices).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Create bill/ })).toBeNull()
  })

  it('does not offer a bill when the bills could not be loaded, says so, and recovers', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    mocks.invoices.mockRejectedValue(new Error('offline'))
    open(frontDesk)
    const problem = await screen.findByRole('alert')
    expect(problem.textContent).toContain('Could not load bills')
    await lineOf('Asha')
    expect(screen.queryByRole('button', { name: /Create bill/ })).toBeNull()

    mocks.invoices.mockResolvedValue([])
    await userEvent.click(within(problem).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Create bill for Asha Madeup' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('makes the bill of the visit with its charges filled in, then takes the payment', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    mocks.createInvoice.mockImplementation(async (data: InvoiceInput) => {
      const made = bill(71, data.amount, 'Pending', { patient_id: data.patient_id, appointment_id: data.appointment_id })
      mocks.invoices.mockResolvedValue([made])
      return made
    })
    mocks.pay.mockImplementation(async () => {
      const paid = bill(71, 500, 'Paid', { appointment_id: 1 })
      mocks.invoices.mockResolvedValue([paid])
      return paid
    })
    open(frontDesk)
    await userEvent.click(await screen.findByRole('button', { name: 'Create bill for Asha Madeup' }))
    const form = within(await screen.findByRole('dialog'))
    await form.findByDisplayValue('Consultation')
    expect(mocks.suggest).toHaveBeenCalledTimes(1)
    expect(mocks.suggest).toHaveBeenCalledWith(1)
    await userEvent.click(form.getByRole('button', { name: /^Create (bill|invoice)$/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({ patient_id: 10, appointment_id: 1, amount: 500, items: [{ service_name: 'Consultation', quantity: 1, unit_price: 500 }] })

    await userEvent.click(await screen.findByRole('button', { name: 'Collect ₹500 from Asha Madeup' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save payment' }))
    expect(await screen.findByText('₹500 paid')).toBeTruthy()
    expect(mocks.pay.mock.calls[0]).toEqual([71, { status: 'Paid', payment_mode: 'Cash', transaction_id: '' }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not overwrite a charge that was typed before the suggestion arrived', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    let answer: (value: unknown) => void = () => undefined
    mocks.suggest.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    open(frontDesk)
    await userEvent.click(await screen.findByRole('button', { name: 'Create bill for Asha Madeup' }))
    const form = within(await screen.findByRole('dialog'))
    await userEvent.type(form.getAllByRole('spinbutton').at(-1)!, '750')
    answer({ appointment_id: 1, patient_id: 10, items: [{ service_name: 'Consultation', quantity: 1, unit_price: 500, total_price: 500 }], total_amount: 500 })
    await waitFor(() => expect(form.getByDisplayValue('750')).toBeTruthy())
    expect(form.queryByDisplayValue('Consultation')).toBeNull()
  })

  it('checks a patient in at once, and takes it back when the server refuses', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Scheduled')])
    let refuse: (reason: Error) => void = () => undefined
    mocks.status.mockImplementation(() => new Promise((_, reject) => { refuse = reject }))
    open(frontDesk)
    await userEvent.click(await screen.findByRole('button', { name: 'Check in Asha Madeup' }))
    const line = await lineOf('Asha')
    expect(await line.findByText('Waiting')).toBeTruthy()
    expect(line.queryByRole('button', { name: /Check in/ })).toBeNull()

    refuse(new Error('refused'))
    expect((await line.findByRole('alert')).textContent).toBe('Could not check in. Try again.')
    expect(line.getByRole('button', { name: 'Check in Asha Madeup' })).toBeTruthy()
    expect(line.getByText('Expected')).toBeTruthy()
  })
})

describe('Today for a doctor', () => {
  it('starts the consultation and has nothing about bills', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting'), row(2, 'Ongoing', { encounter_id: 7 }), row(3, 'Completed')])
    open(doctor)
    expect((await lineOf('Chitra')).getByRole('link', { name: 'Open the chart of Chitra Madeup' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Start consultation for Asha Madeup' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Resume consultation for Bela Madeup' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /bill|Collect/i })).toBeNull()
    expect(mocks.invoices).not.toHaveBeenCalled()
  })

  it('stays the same when the doctor may also handle bills', async () => {
    mocks.appointments.mockResolvedValue([row(1, 'Waiting')])
    open(user('Doctor', [...doctor.role!.permissions!.map(permission => permission.name), 'manage_billing', 'view_billing']))
    expect((await lineOf('Asha')).getByRole('link', { name: 'Start consultation for Asha Madeup' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /bill|Collect/i })).toBeNull()
  })
})

describe('Today while the list is on its way', () => {
  it('says it is loading and shows no numbers that are not known', async () => {
    mocks.appointments.mockImplementation(never)
    open(frontDesk)
    expect(screen.getByRole('status').textContent).toContain('Loading the queue')
    for (const name of ['All', 'Waiting', 'With doctor', 'Expected', 'Finished']) expect(screen.getByRole('button', { name })).toBeTruthy()
    expect(screen.queryByText('No appointments')).toBeNull()
  })
})
