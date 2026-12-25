import { useState } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import { isAxiosError } from 'axios'
import { toast } from 'react-toastify'
import { keepPreviousData, useQueryClient, useQuery } from '@tanstack/react-query'
import { usePatient } from '../hooks/usePatients'
import { useVisitHistory } from '../hooks/useVisits'
import { useLabResults } from '../hooks/useLabResults'
import { useAppointments } from '../hooks/useAppointments'
import { useClinic } from '../hooks/useSettings'
import { useInvoices } from '../hooks/useBilling'
import { useDoctors, useMe } from '../hooks/useUsers'
import { FIRST_VISITS } from '../hooks/useChartPreload'
import { getAllergies } from '../api/clinicalHistory'
import { submitVisitLabOrder } from '../api/visits'
import { Icons } from '../components/Icons'
import { MenuButton } from '../components/MenuButton'
import { PatientStrip } from '../components/PatientStrip'
import { PrintableVisit } from '../components/PrintableVisit'
import { LinkedLabReports } from '../components/LinkedLabReports'
import { ClinicalHistory } from '../components/ClinicalHistory'
import { PatientSnapshot } from '../components/PatientSnapshot'
import { LabTable, UnifiedPatientTimeline } from '../components/UnifiedPatientTimeline'
import { PatientBrainSidebar } from '../components/PatientBrainSidebar'
import { AiChartSummary } from '../components/AiChartSummary'
import { PGAssistantDrawer } from '../components/PGAssistantDrawer'
import { PreparePatientModal } from '../components/PreparePatientModal'
import { ChangesSinceLastVisitModal } from '../components/ChangesSinceLastVisitModal'
import { OpenLoopsModal } from '../components/OpenLoopsModal'
import { MedicationIntelligenceModal } from '../components/MedicationIntelligenceModal'
import { AllergyTag, Empty, LoadError, Loading, Modal, PageLoading, Sheet, Tabs, VisitStatus } from '../components/ui'
import type { TabItem } from '../components/ui'
import { OverviewTab } from './chart/OverviewTab'
import { ContactDialog } from './chart/ContactDialog'
import { CorrectionDialog } from './chart/CorrectionDialog'
import { LabResultDialog } from './chart/LabResultDialog'
import { can, consultationPath, localDate } from '../utils/workflow'
import { fmtDate, fmtMoney, patientName } from '../utils/format'
import { latestPerTest } from '../utils/labResults'
import type { LabResult, VisitResponse } from '../types'

type ActiveTab = 'overview' | 'timeline' | 'clinical' | 'labs' | 'billing'
type Panel = 'ask' | 'prepare' | 'changes' | 'loops' | 'medicines' | 'contact' | null

/** A new page for each patient. Nothing of the one before, not even for a moment, may show under the next name. */
export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>()
  return <PatientChart key={id} id={id} />
}

function PatientChart({ id }: { id?: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const patientId = Number(id)
  const [chartParams, setChartParams] = useSearchParams()
  const setActiveTab = (tab: ActiveTab) => setChartParams({ tab }, { replace: true })

  const [panel, setPanel] = useState<Panel>(null)
  const [question, setQuestion] = useState<string | undefined>()
  const [editingLab, setEditingLab] = useState<LabResult | null>(null)
  const [correcting, setCorrecting] = useState<VisitResponse | null>(null)
  const [printVisit, setPrintVisit] = useState<{ visit: VisitResponse; type: 'report' | 'prescription' } | null>(null)
  const ask = (prompt?: string) => { setQuestion(prompt); setPanel('ask') }
  const closePanel = () => setPanel(null)

  // Only ask the server for what this person may see. Otherwise every chart opens with "permission denied".
  const { data: me } = useMe()
  const seesClinical = can(me, 'view_clinical'), writesClinical = can(me, 'manage_clinical'), seesBilling = can(me, 'view_billing')
  const clinical = seesClinical ? patientId : undefined
  const { data: patient, isLoading: loadingPatient, isPlaceholderData: isFromList, isError: patientFailed, error, refetch } = usePatient(patientId)
  const [visitLimit, setVisitLimit] = useState(FIRST_VISITS)
  const visits = useVisitHistory(clinical, visitLimit, { placeholderData: keepPreviousData })
  const labs = useLabResults(clinical)
  const invoices = useInvoices(patientId, undefined, undefined, { enabled: seesBilling })
  const appointments = useAppointments({ patient_id: patientId })
  const allergies = useQuery({ queryKey: ['clinicalHistory', patientId, 'allergies'], queryFn: () => getAllergies(patientId), enabled: !!clinical })
  const { data: clinic } = useClinic()
  const { data: doctors } = useDoctors()

  if (loadingPatient || !me) return <PageLoading label="Loading the chart…" shape="lines" />
  if (!patient) {
    const missing = !patientFailed || (isAxiosError(error) && error.response?.status === 404)
    return <div className="page"><Sheet>{missing ? <Empty title="This patient was not found" action={<button type="button" onClick={() => navigate('/patients')} className="btn">All patients</button>} /> : <LoadError what="this patient" onRetry={() => void refetch()} className="mt-5" />}</Sheet></div>
  }

  const latestLabs = latestPerTest(labs.data)
  const tabs: TabItem<ActiveTab>[] = [
    ...(seesClinical ? [
      { key: 'overview', label: 'Overview' }, { key: 'timeline', label: 'Timeline', count: visits.isPending ? null : visits.data?.length },
      { key: 'clinical', label: 'History and medicines' }, { key: 'labs', label: 'Lab results', count: labs.isPending ? null : labs.data && latestLabs.length },
    ] as TabItem<ActiveTab>[] : []),
    ...(seesBilling ? [{ key: 'billing', label: 'Invoices', count: invoices.isPending ? null : invoices.data?.length }] as TabItem<ActiveTab>[] : []),
  ]
  const requested = chartParams.get('tab') === 'visits' ? 'timeline' : chartParams.get('tab')
  const activeTab = tabs.find(tab => tab.key === requested)?.key ?? tabs[0]?.key

  // Today's appointment with this doctor leads straight into the note, or back into the one already begun.
  const today = appointments.data?.find(item => localDate(new Date(item.appointment_time)) === localDate() && item.doctor_id === me.id && !['Completed', 'Cancelled', 'No Show'].includes(item.status) && item.encounter_status !== 'Completed')
  const startLink = writesClinical ? (today ? consultationPath(today) : `/visits/new?patient_id=${patientId}&doctor_id=${me.id}`) : undefined
  const startLabel = today?.status === 'Ongoing' || today?.encounter_id ? 'Continue consultation' : 'Start consultation'

  const print = (visit: VisitResponse, type: 'report' | 'prescription') => setPrintVisit(current => current ?? { visit, type })
  const sendOrder = async (visit: VisitResponse) => {
    try {
      const result = await submitVisitLabOrder(visit.encounter.id)
      if (result.status === 'ACCEPTED') toast.success('Lab order sent')
      else toast.info('The lab has not accepted the order yet. It will be tried again on its own.')
      await queryClient.invalidateQueries({ queryKey: ['visitHistory', patientId] })
    } catch { /* the reason is shown by the shared error message */ }
  }
  const editLab = writesClinical ? setEditingLab : undefined

  return (
    <div className="flex h-full flex-col">
      <PatientStrip patient={patient} token={today?.token_number}
        allergy={seesClinical && <AllergyTag records={allergies.data} isPending={allergies.isPending} isError={allergies.isError} detail />}
        actions={<>
          <MenuButton label="More" className="btn-icon" items={[
            ...(seesClinical ? [{ label: 'Before you see them', icon: Icons.eye, onSelect: () => setPanel('prepare') }, { label: 'Ask about this patient', icon: Icons.messages, onSelect: () => ask() }] : []),
            { label: 'Contact details', icon: Icons.phone, onSelect: () => setPanel('contact') },
          ]}>{Icons.more}</MenuButton>
          {startLink && <Link to={startLink} className="btn btn-primary max-md:hidden">{Icons.stethoscope}{startLabel}</Link>}
        </>} />
      <Tabs className="strip-tabs print:hidden" kind="view" label="Patient chart" items={tabs} value={activeTab} onChange={setActiveTab} />

      <div className="strip-below relative [scrollbar-gutter:stable] print:hidden">
        <div className={seesClinical && activeTab !== 'billing' ? 'grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]' : 'max-w-4xl'}>
          <div className="min-w-0">
            {activeTab === 'overview' && <OverviewTab patientId={patientId} visits={visits.data} visitsPending={visits.isPending} visitsFailed={visits.isError} onRetryVisits={() => void visits.refetch()} doctors={doctors} onPrint={print} startLink={startLink} />}

            {activeTab === 'timeline' && (
              <Sheet>
                {visits.isPending || labs.isPending ? <Loading shape="list" rows={7} /> : <>
                  {(visits.isError || labs.isError) && <LoadError what={visits.isError ? 'visits' : 'lab tests'} onRetry={() => { void visits.refetch(); void labs.refetch() }} className="mt-5" />}
                  <UnifiedPatientTimeline patientId={patientId} visits={visits.data} labs={labs.data} canAmend={writesClinical} onPrint={print} onEditLab={editLab} onCorrect={setCorrecting} onSendOrder={visit => void sendOrder(visit)} />
                  {visits.data && visits.data.length >= visitLimit && <div className="border-t border-line px-2.5 py-2"><button type="button" className="btn btn-quiet btn-sm" disabled={visits.isFetching} onClick={() => setVisitLimit(visitLimit + 30)}>{visits.isFetching ? 'Loading…' : 'Show older visits'}</button></div>}
                </>}
              </Sheet>
            )}

            {activeTab === 'clinical' && <ClinicalHistory patientId={patientId} />}

            {activeTab === 'labs' && (
              <div className="grid gap-4">
                <Sheet title="Lab results" sub="The latest result of each test. Trend shows the earlier ones." actions={<Link to="/labs" className="btn btn-sm">{Icons.flask}Order lab tests</Link>}>
                  {labs.isPending ? <Loading shape="table" rows={4} /> : labs.isError ? <LoadError what="lab results" onRetry={() => void labs.refetch()} />
                    : latestLabs.length ? <LabTable patientId={patientId} labs={latestLabs} onEdit={editLab} showDate />
                    : <Empty title="No lab tests yet" sub="Tests ordered in a consultation or in Labs appear here." />}
                </Sheet>
                <LinkedLabReports patientId={patientId} className="sheet px-5 py-4 max-md:px-4" />
              </div>
            )}

            {activeTab === 'billing' && (
              <Sheet title="Invoices" actions={<Link to="/billing" className="btn btn-quiet btn-sm -mr-2">{Icons.billing}Open billing</Link>}>
                {invoices.isPending ? <Loading shape="table" rows={2} /> : invoices.isError ? <LoadError what="invoices" onRetry={() => void invoices.refetch()} />
                  : invoices.data?.length ? (
                    <table className="data-table is-cards">
                      <thead><tr><th scope="col">Invoice</th><th scope="col">For</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr></thead>
                      <tbody>{invoices.data.map(invoice => (
                        <tr key={invoice.id}><td><span className="font-semibold tabular-nums">Number {invoice.id}</span>{invoice.created_at && <span className="block text-sm text-mute">{fmtDate(invoice.created_at)}</span>}</td><td>{invoice.items?.map(item => item.service_name).join(', ')}</td>
                          <td>{invoice.status === 'Pending' ? <span className="status status-warn">{Icons.ring}To be paid</span> : <VisitStatus status={invoice.status} />}</td><td className="num card-side font-semibold">{fmtMoney(invoice.amount)}</td></tr>
                      ))}</tbody>
                    </table>
                  ) : <Empty title="No invoices for this patient" />}
              </Sheet>
            )}
            {!activeTab && <Sheet><Empty title="You can see the contact details of this patient" sub="The medical record and invoices are not open to your role." action={<button type="button" className="btn" onClick={() => setPanel('contact')}>{Icons.phone}Contact details</button>} /></Sheet>}
          </div>

          {seesClinical && activeTab !== 'billing' && (
            <div className="grid min-w-0 gap-4">
              <PatientBrainSidebar patientId={patientId} onOpenPG={ask} onOpenPrepareBrief={() => setPanel('prepare')} onOpenChanges={() => setPanel('changes')} onOpenLoops={() => setPanel('loops')} onOpenMedIntelligence={() => setPanel('medicines')} onOpenTrends={() => setActiveTab('labs')} />
              {activeTab !== 'clinical' && <PatientSnapshot patient={patient} />}
              {writesClinical && <AiChartSummary patientId={patientId} />}
            </div>
          )}
        </div>
      </div>
      {startLink && <div className="strip-foot print:hidden"><Link to={startLink} className="btn btn-primary">{Icons.stethoscope}{startLabel}</Link></div>}

      <PGAssistantDrawer isOpen={panel === 'ask'} onClose={closePanel} patientId={patientId} patientName={patientName(patient)} opdNumber={patient.opd_number} initialQuestion={question} />
      <PreparePatientModal isOpen={panel === 'prepare'} onClose={closePanel} patientId={patientId} onAskPG={ask} />
      <ChangesSinceLastVisitModal isOpen={panel === 'changes'} onClose={closePanel} patientId={patientId} />
      <OpenLoopsModal isOpen={panel === 'loops'} onClose={closePanel} patientId={patientId} />
      <MedicationIntelligenceModal isOpen={panel === 'medicines'} onClose={closePanel} patientId={patientId} />
      {/* Waits for the full record: what is saved here replaces it. */}
      {panel === 'contact' && (isFromList
        ? <Modal title="Contact details" sub={patientName(patient)} onClose={closePanel}><Loading rows={8} className="px-0" /></Modal>
        : <ContactDialog patient={patient} onClose={closePanel} />)}
      {editingLab && <LabResultDialog lab={editingLab} onClose={() => setEditingLab(null)} />}
      {correcting && <CorrectionDialog visit={correcting} patientId={patientId} onClose={() => setCorrecting(null)} />}
      {printVisit && (
        <PrintableVisit visit={printVisit.visit} patient={patient} clinic={clinic} type={printVisit.type} onAfterPrint={() => setPrintVisit(null)}
          doctor={printVisit.visit.encounter.doctor_id === me.id ? me : doctors?.find(user => user.id === printVisit.visit.encounter.doctor_id)} />
      )}
    </div>
  )
}
