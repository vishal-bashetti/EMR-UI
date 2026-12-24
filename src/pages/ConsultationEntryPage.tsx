import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import ConsultationsPage from './ConsultationsPage'
import { ConsultationPatientPicker } from '../components/ConsultationPatientPicker'
import { Loading } from '../components/ui'

const NewVisitPage = lazy(() => import('./NewVisitPage'))

export default function ConsultationEntryPage() {
  const [params] = useSearchParams()
  if (!params.has('patient_id') && params.get('action') === 'start') return <ConsultationPatientPicker />
  return params.has('patient_id')
    ? <Suspense fallback={<Loading rows={6} label="Loading consultation…" />}><NewVisitPage /></Suspense>
    : <ConsultationsPage />
}
