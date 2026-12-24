import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getVitalConfigs, getLastVisit, getVisitHistory, createVisit, updateVisit } from '../api/visits'
import type { QueryClient } from '@tanstack/react-query'
import type { VisitPayload, VisitResponse } from '../types'

export const useVitalConfigs = () => useQuery({ queryKey: ['vitalConfigs'], queryFn: getVitalConfigs })

export const useLastVisit = (patientId?: number) =>
  useQuery({
    queryKey: ['lastVisit', patientId],
    queryFn: () => getLastVisit(patientId as number),
    enabled: !!patientId,
  })

export const useVisitHistory = (patientId?: number, limit = 6, options?: any) =>
  useQuery<VisitResponse[]>({
    queryKey: ['visitHistory', patientId, limit],
    queryFn: () => getVisitHistory(patientId as number, limit),
    ...options,
    enabled: !!patientId && (options?.enabled ?? true),
  })

/** Everything that shows what was written at a visit. */
export const refreshAfterVisit = (qc: QueryClient, patientId: number) => {
  for (const key of ['visitHistory', 'lastVisit', 'labResults', 'patientTrends', 'changesSinceLastVisit', 'historyPrescriptions', 'patientBrain', 'openLoops']) {
    void qc.invalidateQueries({ queryKey: [key, patientId] })
  }
  void qc.invalidateQueries({ queryKey: ['appointments'] })
}

export const useCreateVisit = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createVisit,
    onSuccess: (_, vars) => refreshAfterVisit(qc, vars.patient_id),
  })
}

export const useUpdateVisit = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: VisitPayload }) => updateVisit(id, data),
    onSuccess: (_, vars) => refreshAfterVisit(qc, vars.data.patient_id),
  })
}
