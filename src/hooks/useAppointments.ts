import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getAppointments,
  getAppointment,
  createAppointment,
  updateAppointment,
  moveAppointment,
  updateAppointmentStatus,
  deleteAppointment,
  getAppointmentStatuses,
  createAppointmentStatus,
  getAppointmentTypes,
} from '../api/appointments'
import { cachedAppointments, findAppointment, patchAppointment } from '../utils/queryCache'
import type { AppointmentInput, AppointmentMove, AppointmentsQuery, User } from '../types'

export const useCreateAppointmentStatus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createAppointmentStatus,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['appointmentStatuses'] }),
  })
}

export const useAppointments = (params?: AppointmentsQuery, options?: { enabled?: boolean; refetchInterval?: number }) => {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['appointments', params],
    queryFn: () => getAppointments(params),
    // A day that is part of a week already on hand is shown at once.
    placeholderData: () => cachedAppointments(qc, params),
    ...options,
  })
}

export const useAppointment = (id?: number | null) => {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['appointment', id],
    queryFn: () => getAppointment(id as number),
    enabled: !!id,
    placeholderData: () => id ? findAppointment(qc, id) : undefined,
  })
}

export const useCreateAppointment = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createAppointment,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['appointments'] }),
  })
}

export const useUpdateAppointment = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: AppointmentInput }) => updateAppointment(id, data),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ['appointments'] })
      qc.invalidateQueries({ queryKey: ['appointment', variables.id] })
    },
  })
}

export const useMoveAppointment = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...to }: AppointmentMove & { id: number }) => moveAppointment(id, to),
    // The patient stands in the new place at once. If the server says no, they go back.
    onMutate: async ({ id, doctor_id, appointment_time }) => {
      await qc.cancelQueries({ queryKey: ['appointments'] })
      const row = findAppointment(qc, id)
      patchAppointment(qc, id, {
        ...(doctor_id !== undefined && { doctor_id, doctor: qc.getQueryData<User[]>(['doctors'])?.find(doctor => doctor.id === doctor_id) }),
        ...(appointment_time !== undefined && { appointment_time }),
      })
      return { before: row && { doctor_id: row.doctor_id, doctor: row.doctor, appointment_time: row.appointment_time } }
    },
    onError: (_, { id }, context) => { if (context?.before) patchAppointment(qc, id, context.before) },
    onSettled: (_, __, { id }) => Promise.all([qc.invalidateQueries({ queryKey: ['appointments'] }), qc.invalidateQueries({ queryKey: ['appointment', id] })]),
  })
}

export const useUpdateAppointmentStatus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => updateAppointmentStatus(id, status),
    // The row changes as soon as the button is pressed. If the server says no, it goes back.
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ['appointments'] })
      const before = findAppointment(qc, id)?.status
      patchAppointment(qc, id, { status })
      return { before }
    },
    onError: (_, { id }, context) => { if (context?.before) patchAppointment(qc, id, { status: context.before }) },
    onSettled: (_, __, { id }) => Promise.all([qc.invalidateQueries({ queryKey: ['appointments'] }), qc.invalidateQueries({ queryKey: ['appointment', id] })]),
  })
}

export const useDeleteAppointment = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: deleteAppointment,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['appointments'] }),
  })
}

export const useAppointmentStatuses = () =>
  useQuery({ queryKey: ['appointmentStatuses'], queryFn: getAppointmentStatuses })

export const useAppointmentTypes = (query?: string) =>
  useQuery({ 
    queryKey: ['appointmentTypes', query], 
    queryFn: () => getAppointmentTypes(query),
    enabled: query === undefined || query.length > 1,
  })
