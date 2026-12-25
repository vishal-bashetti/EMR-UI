import type { AllergyRecord } from '../../api/clinicalHistory'
import type { PrescriptionInput } from '../../types'
import { matchesAllergy } from '../../utils/clinical'

/** What was copied from the last visit. Anything different from it was written today and shows in pen blue. */
export interface CopiedVisit {
  date: string
  reason: string; notes: string; quickNotes: string; advice: string; followupDays: string
  complaints: string[]; diagnoses: string[]; treatments: string[]; medicines: string[]
}
export const pen = (value: string, old?: string | string[] | null) =>
  value && (Array.isArray(old) ? !old.includes(value) : value !== old) ? 'text-pen' : ''

/** Every medicine on the note whose name matches an allergy on record. */
export const findConflicts = (medicines: PrescriptionInput[], allergies: AllergyRecord[]) =>
  medicines.flatMap(medicine => allergies.filter(allergy => matchesAllergy(medicine.name, allergy.allergen)).map(allergy => ({ medicine, allergy })))

/** Medicines nobody could take as written: no dose in any part of the day, and not "when needed". */
export const withoutDose = (medicines: PrescriptionInput[]) =>
  medicines.filter(item => item.name.trim() && item.when !== 'SOS' && [item.morning, item.afternoon, item.evening, item.night].every(dose => !dose?.trim() || dose.trim() === '0'))
