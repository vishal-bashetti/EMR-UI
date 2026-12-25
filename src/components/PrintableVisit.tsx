import { useState, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Patient, VisitResponse, Clinic, User } from '../types'
import api from '../api/axios'
import { useVitalConfigs } from '../hooks/useVisits'
import { ageOf, fmtDate, fmtTime, patientName, personName, plural, utc } from '../utils/format'

interface Props {
  visit: VisitResponse
  patient: Patient
  clinic?: Clinic
  doctor?: User
  type: 'prescription' | 'report'
  onAfterPrint: () => void
}

export function PrintableVisit({ visit, patient, clinic, doctor, type, onAfterPrint }: Props) {
  const [signatureUrl, setSignatureUrl] = useState<string | null | undefined>()
  const printDocument = useRef<HTMLDivElement>(null)
  const { data: configs } = useVitalConfigs()
  const finishPrint = useRef(onAfterPrint)
  useEffect(() => { finishPrint.current = onAfterPrint }, [onAfterPrint])

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    if (doctor?.id && doctor?.signature_path) {
      api.get(`/users/${doctor.id}/signature/image`, { responseType: 'blob' })
        .then(res => {
          if (!active) return
          objectUrl = URL.createObjectURL(res.data)
          setSignatureUrl(objectUrl)
        })
        .catch(() => { if (active) setSignatureUrl(null) })
    } else {
      setSignatureUrl(null)
    }
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [doctor?.id, doctor?.signature_path])

  useEffect(() => {
    if (signatureUrl === undefined || !printDocument.current) return
    let active = true
    const images = [...printDocument.current.querySelectorAll('img')]
    const afterPrint = () => finishPrint.current()
    window.addEventListener('afterprint', afterPrint, { once: true })
    void Promise.allSettled(images.map(image => image.decode())).then(() => {
      if (active) window.print()
    })
    return () => {
      active = false
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [signatureUrl])

  const { encounter } = visit
  const medicines = visit.prescriptions?.flatMap(item => item.items || []) || []
  const facts = [ageOf(patient.dob) !== null ? plural(ageOf(patient.dob)!, 'year') : null, patient.gender, patient.blood_group && `Blood group ${patient.blood_group}`]
  // Patients are told a day, even when the doctor chose "in 90 days".
  const followup = (() => {
    if (encounter.followup_date) return encounter.followup_date
    if (!encounter.followup_days && !encounter.followup_months) return null
    const day = new Date(utc(encounter.encounter_date))
    if (encounter.followup_days) day.setDate(day.getDate() + Number(encounter.followup_days))
    else day.setMonth(day.getMonth() + Number(encounter.followup_months))
    return day
  })()
  const contact = [clinic?.phone && `Phone ${clinic.phone}`, clinic?.whatsapp && `WhatsApp ${clinic.whatsapp}`, clinic?.support_email, clinic?.website].filter(Boolean)

  return createPortal(
    <div ref={printDocument} className="visit-print-document hidden print:block">
      <header className="flex break-inside-avoid items-center gap-5 border-b-2 border-ink pb-4">
        <img src={clinic?.logo_path ? `/api/${clinic.logo_path.replace(/\\/g, '/')}` : '/logo.png'} alt="" className="size-16 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="text-2xl font-bold">{clinic?.name || 'Clinic'}</p>
          {clinic?.address && <p className="text-mute">{clinic.address}</p>}
        </div>
        <div className="text-right"><p className="text-lg font-semibold">{type === 'report' ? 'Visit report' : 'Prescription'}</p><p className="text-mute">{fmtDate(utc(encounter.encounter_date))}, {fmtTime(utc(encounter.encounter_date))}</p></div>
      </header>

      <div className="flex break-inside-avoid items-baseline justify-between gap-6 border-b border-line-strong py-3">
        <div><p className="text-lg font-bold">{patientName(patient)}</p><p className="text-mute">{facts.filter(Boolean).join(', ')}</p></div>
        {patient.opd_number && <p className="font-semibold">{patient.opd_number}</p>}
      </div>

      {type === 'report' && (
        <div className="space-y-4 pt-4">
          {visit.vitals?.length > 0 && (
            <Part title="Vitals"><dl className="flex flex-wrap gap-x-8 gap-y-2">{(visit.vitals as (typeof visit.vitals[number] & { name?: string; unit?: string })[]).map((vital, index) => (
              <div key={index}><dt className="text-sm text-mute">{vital.name || configs?.find(item => item.id === vital.vital_config_id)?.name || 'Reading'}</dt><dd className="text-lg font-semibold tabular-nums">{vital.value} <span className="text-sm font-normal text-mute">{vital.unit}</span></dd></div>
            ))}</dl></Part>
          )}
          {visit.complaints?.length > 0 && <Part title="Complaints"><ul className="list-disc pl-5">{visit.complaints.map((item, index) => <li key={index}>{item.complaint}{item.duration && `, ${item.duration}`}</li>)}</ul></Part>}
          {visit.diagnoses?.length > 0 && <Part title="Diagnosis"><ul className="list-disc pl-5">{visit.diagnoses.map((item, index) => <li key={index} className="font-medium">{item.diagnosis}</li>)}</ul></Part>}
          {encounter.quick_notes && <Part title="Clinical notes"><p className="whitespace-pre-wrap">{encounter.quick_notes}</p></Part>}
        </div>
      )}

      {(type === 'prescription' || medicines.length > 0) && (
        <section className="pt-4">
          <h2 className="mb-2 break-after-avoid">{type === 'report' ? 'Medicines' : 'Rx'}</h2>
          {medicines.length ? (
            <table className="w-full border-collapse text-left">
              <thead><tr className="border-b border-ink text-sm">{['', 'Medicine', 'Morning', 'Afternoon', 'Evening', 'Night', 'When', 'Days'].map((label, index) => <th key={index} scope="col" className={`py-1.5 pr-3 font-semibold ${index > 1 && index < 6 ? 'text-center' : ''}`}>{label}</th>)}</tr></thead>
              <tbody>
                {medicines.map((item, index) => (
                  <tr key={index} className="break-inside-avoid border-b border-line align-top">
                    <td className="py-2 pr-3 text-mute">{index + 1}</td>
                    <td className="py-2 pr-3"><span className="font-semibold">{item.name}</span>{item.details && <span className="block text-sm">{item.details}</span>}</td>
                    {[item.morning, item.afternoon, item.evening, item.night].map((dose, slot) => <td key={slot} className="py-2 pr-3 text-center tabular-nums">{dose?.trim() && dose.trim() !== '0' ? <b className="text-lg font-bold">{dose}</b> : <span className="text-mute">0</span>}</td>)}
                    <td className="py-2 pr-3">{item.when === 'SOS' ? 'Only when needed' : item.when || 'As directed'}</td>
                    <td className="py-2 tabular-nums">{item.duration_days ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-mute">No medicines were prescribed at this visit.</p>}
        </section>
      )}

      {(encounter.advice || followup) && (
        <div className="space-y-4 pt-5">
          {encounter.advice && <Part title="Advice"><p className="whitespace-pre-wrap">{encounter.advice}</p></Part>}
          {followup && <Part title="Next visit"><p className="text-lg font-semibold">{fmtDate(followup)}</p></Part>}
        </div>
      )}

      <div className="mt-10 flex break-inside-avoid justify-end">
        <div className="w-60 text-center">
          <div className="mb-2 flex h-16 items-end justify-center border-b border-line-strong">{signatureUrl && <img src={signatureUrl} alt="Signature" className="max-h-full object-contain mix-blend-multiply" />}</div>
          <p className="font-semibold">{doctor ? `Dr. ${personName(doctor.username)}` : 'Doctor'}</p>
        </div>
      </div>
      {contact.length > 0 && <footer className="mt-8 flex flex-wrap justify-center gap-x-6 border-t border-line pt-3 text-sm text-mute">{contact.map(item => <span key={item as string}>{item}</span>)}</footer>}
    </div>,
    document.body,
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="break-inside-avoid"><h2 className="mb-1">{title}</h2>{children}</section>
