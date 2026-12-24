import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Patient } from '../types'
import { ageSex, patientName } from '../utils/format'
import { Icons } from './Icons'

/** The same strip on every patient screen, so token, name and allergy are always in the same place. */
export function PatientStrip({ patient, token, allergy, actions, extra, to }: {
  patient?: Patient | null; token?: string | null; allergy: ReactNode; actions?: ReactNode; extra?: ReactNode
  /** Makes the name a link, for screens that are not the chart itself. */
  to?: string
}) {
  const navigate = useNavigate()
  const facts = [ageSex(patient), patient?.opd_number, patient?.blood_group, patient?.language ? `Speaks ${patient.language}` : null]
  return (
    <header className="strip print:hidden">
      <button type="button" className="x-btn strip-back" aria-label="Back" onClick={() => window.history.length > 1 ? navigate(-1) : navigate('/today')}>{Icons.chevronLeft}</button>
      {token && <div className="token"><span className="sr-only">Token </span>{token}</div>}
      <div className="min-w-0 flex-1 md:flex-none">
        <h1 className="strip-name">{to ? <Link to={to} className="link link-ink !font-bold">{patientName(patient, '…')}</Link> : patientName(patient, '…')}</h1>
        <p className="strip-facts">
          {facts.filter(Boolean).map(fact => <span key={fact}>{fact}</span>)}
          {patient?.contact_number && <span className="hidden 2xl:inline">{patient.contact_number}</span>}
          {extra}
        </p>
      </div>
      {allergy}
      {actions && <div className="strip-acts">{actions}</div>}
    </header>
  )
}
