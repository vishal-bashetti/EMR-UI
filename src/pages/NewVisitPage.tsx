import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { isAxiosError } from 'axios'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePatient } from '../hooks/usePatients'
import { useDoctors, useMe } from '../hooks/useUsers'
import { useVitalConfigs, useVisitHistory, refreshAfterVisit, useCreateVisit, useUpdateVisit } from '../hooks/useVisits'
import { useAppointmentStatuses, useAppointments, useCreateAppointment } from '../hooks/useAppointments'
import { useLabCatalog, useLabResults, useComboCatalog, useOrderCombo } from '../hooks/useLabResults'
import { useLISStatus } from '../hooks/useLISIntegration'
import { useClinic } from '../hooks/useSettings'
import { useChosenInSight } from '../hooks/useChosenInSight'
import { getLastVisit, getVisitById, getVisitLabOrder, submitVisitLabOrder } from '../api/visits'
import { getAllergies } from '../api/clinicalHistory'
import { startAppointment } from '../api/appointments'
import { Icons } from '../components/Icons'
import { MenuButton } from '../components/MenuButton'
import { PatientStrip } from '../components/PatientStrip'
import { PrintableVisit } from '../components/PrintableVisit'
import { AiChartSummary } from '../components/AiChartSummary'
import { ClinicalAiAssistant } from '../components/ClinicalAiAssistant'
import { ConsultationContext } from '../components/ConsultationContext'
import { PatientBrainSidebar } from '../components/PatientBrainSidebar'
import { PGAssistantDrawer } from '../components/PGAssistantDrawer'
import { PreparePatientModal } from '../components/PreparePatientModal'
import { ChangesSinceLastVisitModal } from '../components/ChangesSinceLastVisitModal'
import { OpenLoopsModal } from '../components/OpenLoopsModal'
import { MedicationIntelligenceModal } from '../components/MedicationIntelligenceModal'
import { SmartPlanExtractionModal } from '../components/SmartPlanExtractionModal'
import { AllergyTag, Empty, Loading, LoadError, Modal, Notice, VisitStatus } from '../components/ui'
import { ComplaintsEntry, DiagnosesEntry, FollowupEntry, NotesEntry, TreatmentsEntry, VitalsEntry, VitalsLoading } from './visit/entries'
import type { ComplaintRow, DiagnosisRow, SectionKey, TreatmentRow } from './visit/entries'
import { findConflicts, withoutDose } from './visit/copied'
import type { CopiedVisit } from './visit/copied'
import { MedicinesEntry } from './visit/MedicinesEntry'
import { LabsEntry } from './visit/LabsEntry'
import type { LabItem } from './visit/LabsEntry'
import { SignDialog } from './visit/SignDialog'
import { alreadyOrdered, finishedAtVisit, latestPerTest } from '../utils/labResults'
import { can, consultationPath, localDate } from '../utils/workflow'
import { fmtDate, fmtDateTime, fmtDay, fmtTime, patientName, utc } from '../utils/format'
import { cn } from '../utils/cn'
import type { PrescriptionInput, VisitPayload, VisitResponse, VisitLabOrderIntent } from '../types'

type CarryStatus = 'loading' | 'loaded' | 'none' | 'error' | null
type Panel = 'ask' | 'prepare' | 'changes' | 'loops' | 'medicines' | 'plan' | 'summary' | null

const detailOf = (error: unknown, fallback: string) =>
  isAxiosError(error) ? (error.response?.data as { detail?: string })?.detail || error.message : fallback

/** A new note for each patient, so that nothing written for one can stay in the form under the name of the next. */
export default function NewVisitPage() {
  const [params] = useSearchParams()
  return <VisitNote key={params.get('patient_id')} />
}

function VisitNote() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const patientId = Number(searchParams.get('patient_id'))
  const appointmentId = searchParams.get('appointment_id') ? Number(searchParams.get('appointment_id')) : null

  const { data: me } = useMe()
  const { data: clinic } = useClinic()
  const { data: doctors } = useDoctors()
  const doctorIdFromUrl = searchParams.get('doctor_id') ? Number(searchParams.get('doctor_id')) : null
  const [assignedDoctorId, setAssignedDoctorId] = useState<number | null>(null)
  const doctorId = assignedDoctorId ?? doctorIdFromUrl ?? me?.id ?? 0

  const canManageClinical = me?.role?.name === 'Admin' || me?.role?.permissions?.some(p => p.name === 'manage_clinical') || false

  const [printType, setPrintType] = useState<'prescription' | 'report' | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [question, setQuestion] = useState<string | undefined>()
  const ask = (prompt?: string) => { setQuestion(prompt); setPanel('ask') }
  const closePanel = () => setPanel(null)

  const handlePrint = (type: 'prescription' | 'report') => {
    setPrintType(current => current ?? type)
  }

  const { data: patient } = usePatient(patientId)
  const allergyRecords = useQuery({
    queryKey: ['clinicalHistory', patientId, 'allergies'],
    queryFn: () => getAllergies(patientId),
    enabled: !!patientId,
  })
  const { data: vitalConfigs, isPending: vitalsPending, isError: vitalsFailed, refetch: refetchVitals } = useVitalConfigs()
  const { data: statuses } = useAppointmentStatuses()
  const { data: labResults, refetch: refetchLabResults } = useLabResults(patientId)
  const createVisit = useCreateVisit()
  const updateVisit = useUpdateVisit()

  const { data: patientAppointments, isLoading: appointmentsLoading, isError: appointmentsFailed, refetch: refetchAppointments } = useAppointments({ patient_id: patientId })
  const { data: history } = useVisitHistory(patientId, 20)
  const createAppointment = useCreateAppointment()

  // ── Form state ──
  const [editingEncounterId, setEditingEncounterId] = useState<number | null>(() => {
    const encId = searchParams.get('encounter_id')
    if (encId) return parseInt(encId, 10)
    return null
  })
  const [editingVersion, setEditingVersion] = useState<number | null>(null)
  const [recordedLabOrder, setRecordedLabOrder] = useState<VisitLabOrderIntent | null>(null)
  const visitLabOrderKey = ['visitLabOrder', editingEncounterId]
  const { data: refreshedLabOrder } = useQuery({
    queryKey: visitLabOrderKey,
    queryFn: ({ signal }) => getVisitLabOrder(editingEncounterId!, signal),
    enabled: !!editingEncounterId && recordedLabOrder?.encounter_id === editingEncounterId,
    staleTime: 0,
    refetchInterval: (query) => query.state.data?.status === 'ACCEPTED' ? false : 10_000,
  })
  const labOrderIntent = recordedLabOrder?.encounter_id === editingEncounterId
    ? refreshedLabOrder ?? recordedLabOrder
    : null
  const rememberLabOrder = (intent: VisitLabOrderIntent | null) => {
    if (intent) queryClient.setQueryData(['visitLabOrder', intent.encounter_id], intent)
    setRecordedLabOrder(intent)
  }

  const [status, setStatus] = useState('Open')
  const isNoShowOrCancelled = status === 'No Show' || status === 'Cancelled'
  const [isStarting, setIsStarting] = useState(false)

  const selectedAppointment = patientAppointments?.find(a => a.id === appointmentId)
  const canStartConsultation = !!selectedAppointment && !editingEncounterId &&
    !['Ongoing', 'Completed', 'Cancelled', 'No Show'].includes(selectedAppointment.status)
  const startConsultation = async () => {
    if (!appointmentId || isStarting) return
    setIsStarting(true)
    try {
      await startAppointment(appointmentId)
      await queryClient.invalidateQueries({ queryKey: ['appointments'] })
      setStatus('Ongoing')
      setSaveError('')
    } catch (e) {
      setSaveError(detailOf(e, 'Could not start the consultation.'))
    } finally {
      setIsStarting(false)
    }
  }
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [quickNotes, setQuickNotes] = useState('')
  const [advice, setAdvice] = useState('')
  const [followupDays, setFollowupDays] = useState<number | ''>('')
  const [followupMonths, setFollowupMonths] = useState<number | ''>('')
  const [followupDate, setFollowupDate] = useState('')
  const [vitals, setVitals] = useState<Record<number, string>>({})
  const [complaints, setComplaints] = useState<ComplaintRow[]>([])
  const [diagnoses, setDiagnoses] = useState<DiagnosisRow[]>([])
  const [treatments, setTreatments] = useState<TreatmentRow[]>([])
  const [selectedLabs, setSelectedLabs] = useState<LabItem[]>([])
  const [selectedCombos, setSelectedCombos] = useState<LabItem[]>([])
  const [prescriptions, setPrescriptions] = useState<PrescriptionInput[]>([])
  const [saveError, setSaveError] = useState('')
  const [lisOrderError, setLisOrderError] = useState<string | null>(null)
  const [isRetryingLisOrder, setIsRetryingLisOrder] = useState(false)
  const [isSigning, setIsSigning] = useState(false)
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [isSigned, setIsSigned] = useState(false)
  const finishedLabs = finishedAtVisit(labResults, editingEncounterId)
  const labsOrdered = alreadyOrdered(labResults, editingEncounterId)
  const labsWaiting = selectedLabs.filter(item => !finishedLabs.some(lab => lab.catalog_id === item.id))
  const draftFields = { reason, notes, quickNotes, advice, followupDays, followupMonths, followupDate, vitals, complaints, diagnoses, treatments, prescriptions, selectedLabs, selectedCombos }
  const draftSnapshot = JSON.stringify(draftFields)
  const hasDocumentation = !!(reason || notes || quickNotes || advice || complaints.length || diagnoses.length || treatments.length || prescriptions.length || selectedLabs.length || selectedCombos.length || Object.values(vitals).some(Boolean))
  const hasUnsavedChanges = !isSigned && (savedSnapshot === null ? hasDocumentation : savedSnapshot !== draftSnapshot)
  useEffect(() => {
    if (editingVersion !== null && savedSnapshot === null) setSavedSnapshot(draftSnapshot)
  }, [editingVersion, savedSnapshot, draftSnapshot])
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [hasUnsavedChanges])

  // ── Copy from the last visit, or load a draft ──
  const [carryStatus, setCarryStatus] = useState<CarryStatus>(null)
  const [copied, setCopied] = useState<CopiedVisit | null>(null)
  const rowsOf = (data: VisitResponse) => ({
    complaints: data.complaints.map(c => ({ complaint: c.complaint, from_date: c.from_date || '', duration: c.duration || '' })),
    diagnoses: data.diagnoses.map(d => ({ diagnosis: d.diagnosis, date: d.date || '' })),
    treatments: data.treatments.map(tr => ({ treatment: tr.treatment, due_date: tr.due_date || '' })),
    medicines: data.prescriptions?.flatMap(p => p.items as PrescriptionInput[]) || [],
  })

  const loadDraft = async (encounterId: number) => {
    setCarryStatus('loading')
    try {
      const data = await queryClient.fetchQuery({ queryKey: ['visit', encounterId], queryFn: () => getVisitById(encounterId), staleTime: 0 })
      const enc = data.encounter, rows = rowsOf(data)
      if (enc.patient_id !== patientId) { setCarryStatus('error'); return }
      if (enc.status === 'Completed') { navigate(`/patients/${patientId}`, { replace: true }); return }
      rememberLabOrder(data.lab_order_intent ?? null)
      setAssignedDoctorId(enc.doctor_id)
      setStatus(enc.status || 'Open')
      setEditingVersion(enc.version)
      setReason(enc.reason || ''); setNotes(enc.notes || ''); setQuickNotes(enc.quick_notes || ''); setAdvice(enc.advice || '')
      setFollowupDays(enc.followup_days || ''); setFollowupDate(enc.followup_date || ''); setFollowupMonths('')
      setVitals(data.vitals.reduce<Record<number, string>>((acc, v) => ({ ...acc, [v.vital_config_id]: v.value || '' }), {}))
      setComplaints(rows.complaints); setDiagnoses(rows.diagnoses); setTreatments(rows.treatments); setPrescriptions(rows.medicines)
      setSelectedLabs(data.lab_order_intent ? [] : enc.draft_orders?.labs ?? [])
      setSelectedCombos(data.lab_order_intent ? [] : enc.draft_orders?.packages ?? [])
      setCarryStatus('loaded')
    } catch { setCarryStatus('error') }
  }

  // Fills only what is still empty, so nothing written today is lost. Vitals are shown as
  // "Was …" next to each box and never copied: they have to be measured again.
  const copyLastVisit = async () => {
    setCarryStatus('loading')
    try {
      const data = await queryClient.fetchQuery({ queryKey: ['lastVisit', patientId], queryFn: () => getLastVisit(patientId) })
      const enc = data.encounter, rows = rowsOf(data)
      setReason(now => now || enc.reason || ''); setNotes(now => now || enc.notes || '')
      setQuickNotes(now => now || enc.quick_notes || ''); setAdvice(now => now || enc.advice || '')
      setComplaints(now => now.some(c => c.complaint.trim()) ? now : rows.complaints)
      setDiagnoses(now => now.some(d => d.diagnosis.trim()) ? now : rows.diagnoses)
      setTreatments(now => now.some(tr => tr.treatment.trim()) ? now : rows.treatments)
      setPrescriptions(now => now.some(p => p.name.trim()) ? now : rows.medicines)
      if (!followupDays && !followupMonths && !followupDate) setFollowupDays(enc.followup_days || '')
      setCopied({
        date: enc.encounter_date, reason: enc.reason || '', notes: enc.notes || '', quickNotes: enc.quick_notes || '', advice: enc.advice || '', followupDays: String(enc.followup_days || ''),
        complaints: rows.complaints.map(c => c.complaint), diagnoses: rows.diagnoses.map(d => d.diagnosis), treatments: rows.treatments.map(tr => tr.treatment), medicines: rows.medicines.map(m => m.name),
      })
      setCarryStatus('loaded')
    } catch (e) { setCarryStatus(isAxiosError(e) && e.response?.status === 404 ? 'none' : 'error') }
  }

  useEffect(() => {
    const encounterId = searchParams.get('encounter_id')
    if (encounterId) void loadDraft(parseInt(encounterId, 10))
    else if (searchParams.get('edit') === 'true') void copyLastVisit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Vital formula computation ──
  const lastComputedVitals = useRef<Record<number, string>>({})
  useEffect(() => {
    if (!vitalConfigs) return
    let updated = false
    const newVitals = { ...vitals }
    vitalConfigs.forEach(vc => {
      if (vc.data_type === 'computed' && vc.formula) {
        let expression = vc.formula
        vitalConfigs.forEach(inner => {
          if (inner.data_type !== 'computed') {
            const val = parseFloat(newVitals[inner.id] || '0') || 0
            const regex = new RegExp(inner.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
            expression = expression.replace(regex, val.toString())
          }
        })
        try {
          const result = new Function(`return ${expression}`)()
          const computed = (isNaN(result) || !isFinite(result) || result === 0) ? '' : result.toFixed(2)
          if (computed !== lastComputedVitals.current[vc.id]) {
            newVitals[vc.id] = computed
            lastComputedVitals.current[vc.id] = computed
            updated = true
          }
        } catch { /* ignore */ }
      }
    })
    if (updated) setVitals(newVitals)
  }, [vitals, vitalConfigs])

  // ── Lab search ──
  const [labSearch, setLabSearch] = useState('')
  const canLoadLabCatalog = !labOrderIntent && (!editingEncounterId || editingVersion !== null)
  const labCatalog = useLabCatalog(labSearch, { enabled: canLoadLabCatalog })
  const comboCatalog = useComboCatalog(labSearch, { enabled: canLoadLabCatalog })
  const orderCombo = useOrderCombo()
  const lisStatus = useLISStatus()

  // ── Which part of the note is on screen ──
  const [activeSection, setActiveSection] = useState<SectionKey>('complaints')
  const partsRow = useChosenInSight<HTMLElement>(activeSection)
  const scroller = useRef<HTMLDivElement>(null)
  const onScroll = useCallback(() => {
    const box = scroller.current
    if (!box) return
    const entries = [...box.querySelectorAll<HTMLElement>('.entry')]
    const line = box.getBoundingClientRect().top + 120
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4
    const current = atEnd ? entries.at(-1) : entries.filter(entry => entry.getBoundingClientRect().top <= line).at(-1) ?? entries[0]
    if (current) setActiveSection(current.id.replace('visit-section-', '') as SectionKey)
  }, [])

  // ── Complaints CRUD ──
  const addComplaint = () => setComplaints(c => [...c, { complaint: '', from_date: '', duration: '' }])
  const removeComplaint = (i: number) => setComplaints(c => c.filter((_, j) => j !== i))
  const updateComplaint = (i: number, field: keyof ComplaintRow, val: string) =>
    setComplaints(c => c.map((item, j) => j === i ? { ...item, [field]: val } : item))

  // ── Diagnoses CRUD ──
  const addDiagnosis = () => setDiagnoses(d => [...d, { diagnosis: '', date: '' }])
  const removeDiagnosis = (i: number) => setDiagnoses(d => d.filter((_, j) => j !== i))
  const updateDiagnosis = (i: number, field: keyof DiagnosisRow, val: string) =>
    setDiagnoses(d => d.map((item, j) => j === i ? { ...item, [field]: val } : item))

  // ── Treatments CRUD ──
  const addTreatment = () => setTreatments(t => [...t, { treatment: '', due_date: '' }])
  const removeTreatment = (i: number) => setTreatments(t => t.filter((_, j) => j !== i))
  const updateTreatment = (i: number, field: keyof TreatmentRow, val: string) =>
    setTreatments(t => t.map((item, j) => j === i ? { ...item, [field]: val } : item))

  // ── Submit ──
  const performSave = async (finalStatus: string, keepOpen = false) => {
    if (canStartConsultation && finalStatus !== 'No Show' && finalStatus !== 'Cancelled') {
      setSaveError('Start the consultation before saving.')
      return
    }
    if (finalStatus === 'Completed' && !reason.trim() && !notes.trim() && !complaints.some(item => item.complaint.trim())) {
      setSaveError('Write a reason, a complaint or a note before signing.'); return
    }
    setIsSigning(false)
    setSaveError('')
    setLisOrderError(null)
    // A test whose result came in while the note waited must not be ordered, and billed, a second time.
    const finished = !keepOpen && editingEncounterId && selectedLabs.length > 0
      ? finishedAtVisit((await refetchLabResults()).data, editingEncounterId) : finishedLabs
    const labsToOrder = selectedLabs.filter(item => !finished.some(lab => lab.catalog_id === item.id))
    const isLisConfigured = !!lisStatus.data?.configured
    const isLisConnected = !!lisStatus.data?.connected
    const lisCodes = [...new Set([...selectedLabs.map(item => item.lis_code).filter((code): code is string => !!code), ...selectedCombos.flatMap(combo => combo.lis_test_codes || [])])]
    const packageCodes = [...new Set(selectedCombos.map(item => item.lis_code).filter((code): code is string => !!code))]

    const payload: VisitPayload = {
      patient_id: patientId,
      doctor_id: doctorId,
      appointment_id: appointmentId,
      status: finalStatus,
      reason: reason || null,
      notes: notes || null,
      quick_notes: quickNotes || null,
      advice: advice || null,
      followup_days: followupDays ? Number(followupDays) : undefined,
      followup_months: followupMonths ? Number(followupMonths) : undefined,
      followup_date: followupDate || undefined,
      vitals: Object.entries(vitals).filter(([, v]) => v !== '').map(([id, value]) => ({ vital_config_id: Number(id), value })),
      complaints: complaints.filter(c => c.complaint.trim()),
      diagnoses: diagnoses.filter(d => d.diagnosis.trim()),
      treatments: treatments.filter(tr => tr.treatment.trim()),
      lab_test_catalogs: labOrderIntent ? undefined : isLisConfigured ? [] : labsToOrder.map(l => l.id),
      lis_order: !labOrderIntent && isLisConfigured && (lisCodes.length > 0 || packageCodes.length > 0) ? {
        test_codes: lisCodes,
        package_codes: packageCodes,
        notes: reason || diagnoses.map(item => item.diagnosis).join(', '),
      } : undefined,
      prescriptions: prescriptions.filter(p => p.name.trim()),
      // Packages are ordered right after this save, so a note that waits for results must not list them again.
      draft_orders: labOrderIntent ? undefined : { labs: labsToOrder, packages: keepOpen || isLisConfigured ? selectedCombos : [] },
    }
    if (keepOpen) {
      delete (payload as Partial<VisitPayload>).lab_test_catalogs
      delete payload.lis_order
    }
    if (editingEncounterId) {
      if (editingVersion === null) {
        setSaveError('The draft is still loading. Save again in a moment.')
        return
      }
      payload.expected_version = editingVersion
    }
    try {
      const saved = editingEncounterId
        ? await updateVisit.mutateAsync({ id: editingEncounterId, data: payload }).catch(async error => {
          // The server can fail after it has locked the note. Look before saying it was not signed.
          const unsure = isAxiosError(error) && (!error.response || error.response.status >= 500)
          const visit = finalStatus === 'Completed' && unsure ? await getVisitById(editingEncounterId).catch(() => null) : null
          if (visit?.encounter.status !== 'Completed') throw error
          refreshAfterVisit(queryClient, patientId)
          return visit
        })
        : await createVisit.mutateAsync(payload)
      const savedVisit = saved.encounter
      const savedLabOrder = saved.lab_order_intent ?? labOrderIntent
      if (!editingEncounterId) setEditingEncounterId(savedVisit.id)
      if (savedLabOrder) {
        rememberLabOrder(savedLabOrder)
        setSelectedLabs([])
        setSelectedCombos([])
      }
      setEditingVersion(savedVisit.version)
      setStatus(finalStatus)
      setSavedSnapshot(savedLabOrder ? JSON.stringify({ ...draftFields, selectedLabs: [], selectedCombos: [] }) : draftSnapshot)
      setSavedAt(fmtTime(new Date()))
      setIsSigned(finalStatus === 'Completed')
      if (keepOpen) {
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('encounter_id', String(savedVisit.id)); nextParams.set('edit', 'true')
        setSearchParams(nextParams, { replace: true })
        return
      }

      if (isLisConfigured || savedLabOrder) {
        if (payload.lis_order && savedLabOrder?.status !== 'ACCEPTED') {
          const sourceId = savedVisit.id
          if (!isLisConnected) {
            setLisOrderError('The lab system is not reachable. The order is kept and will be sent on its own when it is back.')
            return
          }
          try {
            const result = await submitVisitLabOrder(sourceId)
            rememberLabOrder(result)
            if (result.status !== 'ACCEPTED') {
              setLisOrderError(`The lab has not accepted the order yet. It will be tried again on its own. ${result.last_error || ''}`)
              return
            }
          } catch (lisErr) {
            setLisOrderError(`The order is kept and will be tried again. ${detailOf(lisErr, '')}`)
            return
          }
        }
      } else if (selectedCombos.length > 0) {
        // One at a time, each leaving the note once ordered: trying again must not order it twice.
        for (const combo of selectedCombos) {
          await orderCombo.mutateAsync({ patient_id: patientId, combo_id: combo.id })
          setSelectedCombos(items => items.filter(item => item.id !== combo.id))
        }
      }

      navigate(`/patients/${patientId}?tab=timeline`)
    } catch (e) {
      setSaveError((isAxiosError(e) && (e.response?.data as { detail?: string })?.detail) || t('visit.failedSave'))
    }
  }

  const handleRetryLisOrder = async () => {
    if (!editingEncounterId) return
    setIsRetryingLisOrder(true)
    setLisOrderError(null)
    try {
      const result = await submitVisitLabOrder(editingEncounterId)
      rememberLabOrder(result)
      if (result.status !== 'ACCEPTED') setLisOrderError(`The lab has not accepted the order yet. It will be tried again on its own. ${result.last_error || ''}`)
    } catch (e) {
      setLisOrderError(`The lab order could not be sent. ${detailOf(e, '')}`)
    } finally {
      setIsRetryingLisOrder(false)
    }
  }

  const openReview = () => {
    if (!appointmentId && !searchParams.get('edit')) { setSaveError('Choose the appointment for this visit first.'); return }
    if (canStartConsultation) { setSaveError('Start the consultation before signing.'); return }
    setSaveError('')
    setIsSigning(true)
  }

  // ── Leaving with unsaved writing ──
  const [leavingTo, setLeavingTo] = useState<string | null>(null)
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]')
      if (!(link instanceof HTMLAnchorElement) || link.target || link.origin !== window.location.origin || event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault(); event.stopPropagation()
      setLeavingTo(link.pathname + link.search)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [hasUnsavedChanges])

  if (!patientId) {
    return <div className="page"><Empty title={t('visit.missingInfo')} action={<button type="button" onClick={() => navigate('/patients')} className="btn">{t('visit.goBack')}</button>} /></div>
  }

  // ── No appointment chosen yet ──
  const isEditing = searchParams.get('edit') === 'true'
  if (!appointmentId && !isEditing) {
    const pending = patientAppointments?.filter(a => !['Completed', 'Cancelled', 'No Show'].includes(a.status)) || []
    const canBook = can(me, 'manage_appointments')
    const addWalkIn = () => createAppointment.mutate({
      patient_id: patientId, doctor_id: doctorId, appointment_type_id: null, appointment_time: `${localDate()}T${new Date().toTimeString().slice(0, 8)}`, status: 'Scheduled',
    }, {
      onSuccess: data => {
        const params = new URLSearchParams(searchParams)
        params.set('appointment_id', String(data.id))
        navigate(`?${params.toString()}`, { replace: true })
      },
    })
    return (
      <Modal onClose={() => navigate(-1)} title="Which appointment is this for?" sub={patientName(patient, '…')} size="sm"
        footer={<><button type="button" className="btn btn-quiet mr-auto" onClick={() => navigate(-1)}>{t('visit.goBack')}</button>
          {/* Offered only to those the server lets book. The usual doctor role may not. */}
          {canBook && <button type="button" className={cn('btn', !appointmentsLoading && !pending.length && 'btn-primary')} disabled={createAppointment.isPending || appointmentsLoading} onClick={addWalkIn}>{Icons.walkIn}{createAppointment.isPending ? 'Adding…' : 'Add a walk-in now'}</button>}</>}>
        {/* Room for two from the start. A dialog that grows moves its buttons away from under the finger. */}
        <div className="min-h-28">
        {appointmentsLoading ? <div role="status"><span className="sr-only">Loading…</span>{[0, 1].map(row => <span key={row} aria-hidden="true" className="flex h-14 items-center gap-5"><span className="skeleton size-7" /><span className="grid gap-2"><span className="skeleton h-3.5 w-40" /><span className="skeleton h-3 w-24" /></span></span>)}</div>
          : appointmentsFailed ? <LoadError what="appointments" onRetry={() => void refetchAppointments()} className="mx-0" />
          : pending.length ? (
            <ul className="-mx-2.5">
              {pending.map(app => (
                <li key={app.id}>
                  <button type="button" className="menu-item !min-h-14" onClick={() => {
                    if (app.encounter_id && app.encounter_status !== 'Completed') { setEditingEncounterId(app.encounter_id); void loadDraft(app.encounter_id) }
                    navigate(consultationPath(app), { replace: true })
                  }}>
                    <span className="token min-w-10 text-xl">{app.token_number || '–'}</span>
                    <span className="flex-1"><span className="block font-semibold">{fmtDateTime(app.appointment_time)}</span><span className="block text-sm text-mute">{app.appointment_type?.name}</span></span>
                    <VisitStatus status={app.status} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-mute">There is no open appointment for this patient. {canBook ? 'Add a walk-in to start writing.' : 'Ask the front desk to add a walk-in first.'}</p>}
        </div>
      </Modal>
    )
  }

  const name = patientName(patient, '…')
  const chartPath = `/patients/${patientId}`
  const isPending = createVisit.isPending || updateVisit.isPending
  // An empty form would look like an empty draft, and what is typed into it would be replaced when the draft arrives.
  const isDraftMissing = !!editingEncounterId && editingVersion === null
  const canWrite = canManageClinical && !isSigned && !isDraftMissing
  const activeAllergies = allergyRecords.data?.filter(item => item.status === 'Active') ?? []
  const lastVisit = history?.find(visit => visit.encounter.status === 'Completed' && visit.encounter.id !== editingEncounterId)
  const written = (rows: string[]) => rows.map(row => row.trim()).filter(Boolean)
  const chosenTests = [...selectedCombos, ...labsWaiting].map(item => item.name)
  const testsAtVisit = [...finishedLabs.map(lab => `${lab.test_name} ${lab.result_value} ${lab.unit ?? ''}`.trim()), ...chosenTests]

  const sections: { key: SectionKey; label: string; done: boolean }[] = [
    { key: 'complaints', label: t('visit.complaints'), done: !!(reason.trim() || written(complaints.map(c => c.complaint)).length) },
    { key: 'notes', label: 'History and notes', done: !!(notes.trim() || quickNotes.trim()) },
    { key: 'vitals', label: t('visit.vitals'), done: Object.values(vitals).some(Boolean) },
    { key: 'diagnoses', label: t('visit.diagnoses'), done: written(diagnoses.map(d => d.diagnosis)).length > 0 },
    { key: 'treatments', label: t('visit.treatments'), done: !!(advice.trim() || written(treatments.map(tr => tr.treatment)).length) },
    { key: 'prescriptions', label: t('visit.prescriptions'), done: written(prescriptions.map(p => p.name)).length > 0 },
    { key: 'labs', label: 'Lab tests', done: testsAtVisit.length > 0 || !!labOrderIntent },
    { key: 'followup', label: 'Follow-up', done: !!(followupDays || followupMonths || followupDate) },
  ]
  const followupText = followupDate ? fmtDay(followupDate) : followupDays ? `In ${followupDays} days` : followupMonths ? `In ${followupMonths} months` : ''

  const saveState = isPending ? 'Saving…' : isSigned ? 'Signed' : hasUnsavedChanges ? 'Not saved yet' : savedAt ? `Draft saved at ${savedAt}` : editingEncounterId ? (carryStatus === 'loading' ? 'Loading the draft…' : 'Draft') : 'New note'
  const endings = ['No Show', 'Cancelled'].filter(ending => !statuses || statuses.some(item => item.name === ending))

  const visitDataForPrinting = printType && patient ? ({
    encounter: { encounter_date: new Date().toISOString(), quick_notes: quickNotes, advice, followup_days: followupDays, followup_months: followupMonths, followup_date: followupDate },
    vitals: Object.entries(vitals).filter(([, val]) => val).map(([key, value]) => ({ name: vitalConfigs?.find(c => String(c.id) === key)?.name || key, unit: '', value })),
    complaints, diagnoses, treatments,
    prescriptions: prescriptions.length > 0 ? [{ items: prescriptions }] : [],
  } as unknown as VisitResponse) : null

  const context = <div className="grid gap-3.5">
    <ConsultationContext patientId={patientId} />
    <PatientBrainSidebar patientId={patientId} onOpenPG={ask} onOpenPrepareBrief={() => setPanel('prepare')} onOpenChanges={() => setPanel('changes')} onOpenLoops={() => setPanel('loops')}
      onOpenMedIntelligence={() => setPanel('medicines')} onOpenTrends={() => window.open(`${chartPath}?tab=labs`, '_blank', 'noopener')} />
    {canManageClinical && <AiChartSummary patientId={patientId} />}
  </div>

  const mainActions = isNoShowOrCancelled ? <>
    <button type="button" className="btn" onClick={() => setStatus('Ongoing')}>Back to the note</button>
    <button type="button" className="btn btn-primary" disabled={isPending || !canManageClinical} onClick={() => void performSave(status)}>{status === 'Cancelled' ? Icons.ban : Icons.check}{isPending ? 'Saving…' : status === 'Cancelled' ? 'Cancel this visit' : 'Save as did not come'}</button>
  </> : canStartConsultation ? (
    <button type="button" className="btn btn-primary" onClick={() => void startConsultation()} disabled={isStarting || !canManageClinical}>{Icons.stethoscope}{isStarting ? 'Starting…' : 'Start consultation'}</button>
  ) : <>
    <button type="button" className="btn" disabled={isPending || !canWrite} onClick={() => void performSave('Ongoing', true)}>Save draft</button>
    <button type="button" className="btn btn-primary" disabled={isPending || !canWrite} onClick={openReview}>{Icons.check}Review and sign</button>
  </>

  return (
    <div className="flex h-full flex-col">
      <PatientStrip patient={patient} token={selectedAppointment?.token_number} to={chartPath}
        allergy={<AllergyTag records={allergyRecords.data} isPending={allergyRecords.isPending} isError={allergyRecords.isError} detail />}
        actions={<>
          <span role="status" className={cn('hidden text-sm whitespace-nowrap lg:inline', hasUnsavedChanges ? 'text-warn' : 'text-mute')}>{saveState}</span>
          <MenuButton label="Print" className="btn-icon max-md:hidden" disabled={!patient || !!printType} items={[
            { label: 'Prescription', icon: Icons.pill, onSelect: () => handlePrint('prescription') },
            { label: 'Visit report', icon: Icons.note, onSelect: () => handlePrint('report') },
          ]}>{Icons.print}</MenuButton>
          <MenuButton label="More" className="btn-icon" items={[
            { label: 'Before you see them', icon: Icons.eye, onSelect: () => setPanel('prepare') },
            { label: 'Ask about this patient', icon: Icons.messages, onSelect: () => ask() },
            { label: 'Print prescription', icon: Icons.print, onSelect: () => handlePrint('prescription'), disabled: !patient || !!printType },
            { label: 'Print visit report', icon: Icons.print, onSelect: () => handlePrint('report'), disabled: !patient || !!printType },
            ...endings.map(ending => ({ label: ending === 'Cancelled' ? 'Cancel this visit' : 'Patient did not come', icon: ending === 'Cancelled' ? Icons.ban : Icons.minus, onSelect: () => { setStatus(ending); setSaveError('') }, disabled: isSigned || status === ending })),
          ]}>{Icons.more}</MenuButton>
          <div className="flex gap-2 max-md:hidden">{mainActions}</div>
        </>} />
      {!isNoShowOrCancelled && (
        <nav ref={partsRow} className="tabs strip-tabs print:hidden" aria-label="Parts of the note">
          {sections.map(section => (
            <button key={section.key} type="button" className="tab" aria-current={activeSection === section.key ? 'true' : undefined} onClick={() => document.getElementById(`visit-section-${section.key}`)?.scrollIntoView({ block: 'start' })}>
              {section.label}{section.done && <span className="text-ok [&>svg]:size-3.5">{Icons.check}<span className="sr-only">written</span></span>}
            </button>
          ))}
        </nav>
      )}

      {(saveError || (lisOrderError && labOrderIntent?.status !== 'ACCEPTED') || carryStatus === 'error') && (
        <div className="mt-3 mr-6 ml-1 grid gap-2 max-md:mx-3.5 print:hidden">
          {saveError && <Notice tone="alert" role="alert">{saveError}</Notice>}
          {carryStatus === 'error' && <Notice tone="alert" role="alert">Could not load the {editingEncounterId ? 'draft' : 'last visit'}. <button type="button" className="link" onClick={() => void (editingEncounterId ? loadDraft(editingEncounterId) : copyLastVisit())}>Try again</button></Notice>}
          {lisOrderError && labOrderIntent?.status !== 'ACCEPTED' && (
            <Notice tone="warn" role="alert" title="The visit is saved. The lab order is not sent yet.">
              <p>{lisOrderError}</p>
              <div className="mt-2 flex gap-2"><button type="button" className="btn btn-sm" disabled={isRetryingLisOrder} onClick={() => void handleRetryLisOrder()}>{Icons.send}{isRetryingLisOrder ? 'Sending…' : 'Send again'}</button><button type="button" className="btn btn-quiet btn-sm" onClick={() => navigate(chartPath)}>{Icons.clipboard}Open chart</button></div>
            </Notice>
          )}
        </div>
      )}

      <div ref={scroller} id="visit-content-scroll" className="strip-below relative [scrollbar-gutter:stable] print:hidden" onScroll={onScroll}>
        {isNoShowOrCancelled ? (
          <section className="sheet"><Empty title={status === 'Cancelled' ? 'This visit will be cancelled' : `${name} did not come`} sub="Nothing clinical is recorded for this visit. Save it, or go back to the note." action={<span className="flex flex-wrap justify-center gap-2 max-md:hidden">{mainActions}</span>} /></section>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_292px]">
            <div className="sheet">
              <div className="flex min-h-13 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-2 max-md:px-3.5">
                <p className="text-mute">
                  {canStartConsultation ? 'The visit has not started. Look at the record, then start the consultation to write.'
                    : copied ? <><b className="font-semibold text-pen">Blue</b> is from today. <b className="font-semibold text-ink">The rest</b> was copied from {fmtDate(utc(copied.date))}.</>
                    : isDraftMissing ? ''
                    : carryStatus === 'none' || (history && !lastVisit) ? 'This is the first visit here.'
                    : lastVisit ? `Last seen ${fmtDate(utc(lastVisit.encounter.encounter_date))}${lastVisit.encounter.reason ? `: ${lastVisit.encounter.reason}` : ''}` : ''}
                </p>
                {(savedAt || hasUnsavedChanges) && <span role="status" className={cn('text-sm lg:hidden', hasUnsavedChanges ? 'text-warn' : 'text-mute')}>{saveState}</span>}
                <span className="-mr-2 ml-auto flex flex-wrap">
                  <button type="button" className="btn btn-quiet btn-sm xl:hidden" onClick={() => setPanel('summary')}>{Icons.clipboard}Patient summary</button>
                  {lastVisit && canWrite && !canStartConsultation && <button type="button" className="btn btn-quiet btn-sm" disabled={carryStatus === 'loading'} onClick={() => void copyLastVisit()} data-tip="Fills the empty parts of this note. Vitals are not copied.">{Icons.copy}{carryStatus === 'loading' ? 'Copying…' : 'Copy last visit'}</button>}
                </span>
              </div>
              {isDraftMissing ? carryStatus === 'error' ? <p className="px-5 py-10 text-center text-mute">The note is not shown, because it could not be loaded.</p> : <Loading rows={9} label="Loading the draft…" className="py-7" /> : <>
              <ComplaintsEntry reason={reason} onReason={setReason} copied={copied} rows={complaints} onAdd={addComplaint} onRemove={removeComplaint} onUpdate={updateComplaint} />
              <NotesEntry notes={notes} onNotes={setNotes} quickNotes={quickNotes} onQuickNotes={setQuickNotes} copied={copied}>
                <ClinicalAiAssistant disabled={!canWrite} data={{
                  reason, notes, advice,
                  complaints: complaints.filter(item => item.complaint.trim()).map(item => [item.complaint, item.duration].filter(Boolean).join(' · ')),
                  vitals: (vitalConfigs || []).filter(item => vitals[item.id]).map(item => `${item.name}: ${vitals[item.id]}`),
                  diagnoses: written(diagnoses.map(item => item.diagnosis)),
                  treatments: written(treatments.map(item => item.treatment)),
                  prescriptions: prescriptions.filter(item => item.name.trim()).map(item => [item.name, item.morning && `Morning: ${item.morning}`, item.afternoon && `Afternoon: ${item.afternoon}`, item.evening && `Evening: ${item.evening}`, item.night && `Night: ${item.night}`, item.when, item.duration_days && `Days: ${item.duration_days}`, item.details].filter(Boolean).join(' · ')),
                  followup: followupDate || (followupDays ? `Follow-up in ${followupDays} days` : followupMonths ? `Follow-up in ${followupMonths} months` : ''),
                }} onApply={text => setNotes(existing => [existing.trim(), text].filter(Boolean).join('\n\n'))} />
              </NotesEntry>
              {vitalsFailed && <LoadError what="the list of vitals" onRetry={() => void refetchVitals()} className="mt-5" />}
              {vitalsPending && <VitalsLoading />}
              {!!vitalConfigs?.length && <VitalsEntry configs={vitalConfigs} values={vitals} onChange={(id, value) => setVitals(now => ({ ...now, [id]: value }))} last={lastVisit?.vitals} lastDate={lastVisit && fmtDate(utc(lastVisit.encounter.encounter_date))} />}
              <DiagnosesEntry rows={diagnoses} onAdd={addDiagnosis} onRemove={removeDiagnosis} onUpdate={updateDiagnosis} readOnly={!canManageClinical} copied={copied} />
              <TreatmentsEntry rows={treatments} onAdd={addTreatment} onRemove={removeTreatment} onUpdate={updateTreatment} readOnly={!canManageClinical} advice={advice} onAdvice={setAdvice} onReadPlan={() => setPanel('plan')} copied={copied} />
              <MedicinesEntry rows={prescriptions} setRows={setPrescriptions} allergies={activeAllergies} copied={copied} onPrint={patient && !printType ? () => handlePrint('prescription') : undefined} onHistory={() => setPanel('medicines')} />
              <LabsEntry finished={finishedLabs} ordered={labsOrdered} tests={labsWaiting} packages={selectedCombos} onTests={setSelectedLabs} onPackages={setSelectedCombos} search={labSearch} onSearch={setLabSearch}
                testCatalog={labCatalog.data as LabItem[] | undefined} packageCatalog={comboCatalog.data as LabItem[] | undefined} searching={labCatalog.isLoading || comboCatalog.isLoading} searchFailed={!!labCatalog.isError}
                past={latestPerTest(labResults)} order={labOrderIntent} lisConfigured={!!lisStatus.data?.configured} lisConnected={!!lisStatus.data?.connected} patientId={patientId} />
              <FollowupEntry days={followupDays} months={followupMonths} date={followupDate} copied={copied}
                onDays={value => { setFollowupDays(value ? Number(value) : ''); setFollowupMonths(''); setFollowupDate('') }}
                onMonths={value => { setFollowupMonths(value ? Number(value) : ''); setFollowupDays(''); setFollowupDate('') }}
                onDate={value => { setFollowupDate(value); setFollowupDays(''); setFollowupMonths('') }} />
              </>}
            </div>
            <aside className="sticky top-0 hidden max-h-[calc(100dvh-13rem)] overflow-y-auto xl:block">{context}</aside>
          </div>
        )}
      </div>
      <div className="strip-foot print:hidden">{mainActions}</div>

      {isSigning && (
        <SignDialog patientName={name} isPending={isPending} canSign={me?.id === doctorId} conflicts={findConflicts(prescriptions, activeAllergies)}
          allergies={{ records: allergyRecords.data, isPending: allergyRecords.isPending, isError: allergyRecords.isError }}
          lines={[
            { mark: 'C/O', text: written([reason, ...complaints.map(c => c.complaint)]).join(', ') },
            { mark: 'Dx', text: written(diagnoses.map(d => d.diagnosis)).join(', ') },
            { mark: 'Rx', text: written(prescriptions.map(p => p.name)).join(', ') },
            { mark: 'Ix', text: [testsAtVisit.join(', '), labsOrdered.length > 0 && `Already ordered: ${labsOrdered.map(lab => lab.test_name).join(', ')}`].filter(Boolean).join('. ') },
            { mark: 'F/U', text: followupText },
          ]}
          noDose={withoutDose(prescriptions).map(item => item.name)}
          missing={sections.filter(section => !section.done && ['vitals', 'diagnoses', 'followup'].includes(section.key)).map(section => section.label.toLowerCase())}
          onSign={() => void performSave('Completed')} onWait={() => void performSave('Waiting')} onClose={() => setIsSigning(false)} />
      )}

      <Modal open={!!leavingTo} onClose={() => setLeavingTo(null)} size="sm" title="Leave without saving?" sub="This note has writing that is not saved yet."
        footer={<>
          <button type="button" className="btn btn-danger mr-auto" onClick={() => navigate(leavingTo!)}>Leave without saving</button>
          <button type="button" className="btn btn-primary" onClick={() => setLeavingTo(null)}>Stay here</button>
        </>} />

      {printType && visitDataForPrinting && patient && (
        <PrintableVisit visit={visitDataForPrinting} patient={patient} clinic={clinic} doctor={me?.id === doctorId ? me : doctors?.find(user => user.id === doctorId)} type={printType} onAfterPrint={() => setPrintType(null)} />
      )}

      <Modal open={panel === 'summary'} onClose={closePanel} placement="side" title="Patient summary" sub={name}><div className="-mx-5">{panel === 'summary' && context}</div></Modal>
      <PGAssistantDrawer isOpen={panel === 'ask'} onClose={closePanel} patientId={patientId} patientName={patient ? name : 'Patient'} opdNumber={patient?.opd_number} initialQuestion={question} />
      <PreparePatientModal isOpen={panel === 'prepare'} onClose={closePanel} patientId={patientId} onAskPG={ask} />
      <ChangesSinceLastVisitModal isOpen={panel === 'changes'} onClose={closePanel} patientId={patientId} />
      <OpenLoopsModal isOpen={panel === 'loops'} onClose={closePanel} patientId={patientId} />
      <MedicationIntelligenceModal isOpen={panel === 'medicines'} onClose={closePanel} patientId={patientId} />
      <SmartPlanExtractionModal isOpen={panel === 'plan'} onClose={closePanel} patientId={patientId} visitId={editingEncounterId || undefined}
        onPlanApplied={actions => {
          const extra = actions.map(a => `${a.type[0].toUpperCase()}${a.type.slice(1).replace(/_/g, ' ')}: ${a.description}${a.due_in ? ` (${a.due_in})` : ''}`).join('\n')
          if (extra) setAdvice(now => now ? `${now}\n${extra}` : extra)
        }} />
    </div>
  )
}
