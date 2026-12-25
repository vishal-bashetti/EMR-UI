import { useEffect } from 'react'
import type { Clinic, ClinicInput } from '../../types'

export { errorText } from '../../utils/errors'

/** "Users (5)", and only "Users" as long as the number is not known. */
export const counted = (title: string, isKnown: boolean) => isKnown ? title : title.replace(/\s*\([^)]*\)$/, '')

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
