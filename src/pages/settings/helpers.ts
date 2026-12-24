import { useEffect } from 'react'
import { isAxiosError } from 'axios'
import type { Clinic, ClinicInput } from '../../types'

/** What failed, then the server's own reason when it gives one. */
export const errorText = (error: unknown, failed: string) => {
  const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
  const reason = Array.isArray(detail) ? detail[0]?.msg : detail
  return typeof reason === 'string' && reason ? `${failed} ${reason.replace(/^Value error, /, '')}` : failed
}

/** Tells the settings page that leaving now would lose edits. */
export function useUnsaved(unsaved: boolean, onUnsaved?: (unsaved: boolean) => void) {
  useEffect(() => {
    onUnsaved?.(unsaved)
    return () => onUnsaved?.(false)
  }, [unsaved, onUnsaved])
}

/** The clinic is saved as one record, so both sections that edit it send all of it. */
export const clinicToInput = (clinic: Clinic): ClinicInput => ({
  name: clinic.name || '',
  address: clinic.address || '',
  support_email: clinic.support_email || '',
  phone: clinic.phone || '',
  whatsapp: clinic.whatsapp || '',
  website: clinic.website || '',
  app_link: clinic.app_link || '',
  notification_settings: clinic.notification_settings || {
    send_prescription: { whatsapp: false },
    send_followup_reminder: { sms: false, whatsapp: false, days_early: 1 },
    send_lab_report: { whatsapp: false },
    appointment_schedule: { sms: false, whatsapp: false },
    next_appointment_schedule: { sms: false, whatsapp: false },
    treatment_reminder: { sms: false, whatsapp: false },
  },
})
