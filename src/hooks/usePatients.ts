import { useMemo } from 'react'
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getPatients, getPatient, createPatient, updatePatient, deletePatient, getPatientAiSummary } from '../api/patients'
import { useSettled } from './useSettled'
import { cachedPatient } from '../utils/queryCache'
import type { Patient, PatientInput } from '../types'

/** Without a search this is every patient of the clinic, which can be a large download: only ask where the list is shown. */
export const usePatients = (search?: string, options?: any) =>
  useQuery<Patient[]>({ queryKey: ['patients', search || undefined], queryFn: () => getPatients(search), ...options })

/**
 * Finds patients while someone types, without loading all of them. The server compares one name at a time,
 * so it gets the longest word and the rest is checked here. That way "Asha Patil" is found too.
 */
export function usePatientSearch(text: string, enabled = true) {
  const wanted = text.trim().toLowerCase()
  const settled = useSettled(wanted, 200)
  const word = settled.split(/\s+/).reduce((longest, part) => part.length > longest.length ? part : longest, '')
  const byText = usePatients(word, { enabled: enabled && !!word, placeholderData: keepPreviousData })
  // A patient without an OPD number is known by the patient ID, which the server search does not look at.
  const id = /^\d{1,7}$/.test(settled) ? Number(settled) : 0
  const byId = useQuery({ queryKey: ['patients', 'by-id', id], queryFn: () => getPatient(id, { quiet: true }), enabled: enabled && id > 0, retry: false })

  const found = useMemo(() => {
    if (!wanted) return []
    const matches = (byText.data ?? []).filter(patient => [patient.first_name, patient.last_name, patient.opd_number, patient.contact_number, patient.email].filter(Boolean).join(' ').toLowerCase().includes(wanted))
    const own = byId.data && String(byId.data.id) === wanted && byId.data.is_active !== 0 ? byId.data : undefined
    return own ? [own, ...matches.filter(patient => patient.id !== own.id)] : matches
  }, [wanted, byText.data, byId.data])

  return {
    found,
    isLooking: enabled && !!wanted && !byText.isError && (settled !== wanted || byText.isPending || byText.isPlaceholderData || byId.isLoading),
    isError: byText.isError,
    refetch: byText.refetch,
  }
}

export const usePatient = (id?: number) => {
  const qc = useQueryClient()
  // The name and age are usually known from the list someone came from, so the chart opens with them.
  return useQuery({ queryKey: ['patients', id], queryFn: () => getPatient(id as number), enabled: !!id, placeholderData: () => cachedPatient(qc, id) })
}

export const usePatientAiSummary = (id?: number, enabled: boolean = false) =>
  useQuery({ queryKey: ['patients', id, 'ai_summary'], queryFn: () => getPatientAiSummary(id as number), enabled: !!id && enabled, staleTime: Infinity })

export const useCreatePatient = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createPatient,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  })
}

export const useUpdatePatient = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: PatientInput }) => updatePatient(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  })
}

export const useDeletePatient = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: deletePatient,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  })
}
