import { useSearchParams } from 'react-router-dom'
import ConsultationsPage from './ConsultationsPage'
// Not lazy: a second lazy step inside this lazy page held the note back for another 0.3 seconds.
import NewVisitPage from './NewVisitPage'
import { ConsultationPatientPicker } from '../components/ConsultationPatientPicker'

export default function ConsultationEntryPage() {
  const [params] = useSearchParams()
  if (params.has('patient_id')) return <NewVisitPage />
  return params.get('action') === 'start' ? <ConsultationPatientPicker /> : <ConsultationsPage />
}
