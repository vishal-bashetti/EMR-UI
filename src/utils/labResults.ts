import type { LabResult, LabResultInput } from '../types'

/**
 * The server replaces the whole record, so everything already on it has to go back: without this a saved
 * result loses its visit, its test and its price, and the day's bill can no longer be worked out.
 * The result date goes along too. Without it the server adds the test to an invoice by itself, and it
 * would be billed again with the day's bill, or each time the result is changed.
 */
export const finishedResult = (lab: LabResult, changes: Pick<LabResultInput, 'result_value' | 'unit' | 'reference_range' | 'notes'>): LabResultInput => ({
  test_name: lab.test_name, patient_id: lab.patient_id, encounter_id: lab.encounter_id, catalog_id: lab.catalog_id, combo_id: lab.combo_id,
  cost: lab.cost, ordered_by: lab.ordered_by, notes: lab.notes ?? undefined,
  result_date: lab.result_date ?? new Date().toISOString().slice(0, 19), status: 'Completed', ...changes,
})

const orderedAt = (lab: LabResult) => lab.ordered_date ?? ''

/** What is still awaited, then the newest result of each test. */
export function latestPerTest(labs: LabResult[] = []) {
  const newest = [...labs].sort((a, b) => orderedAt(b).localeCompare(orderedAt(a)) || b.id - a.id)
  const finished = new Map<string, LabResult>()
  newest.filter(lab => lab.result_value).forEach(lab => { const key = lab.test_name.trim().toLowerCase(); if (!finished.has(key)) finished.set(key, lab) })
  return [...newest.filter(lab => !lab.result_value && lab.status === 'Pending'), ...finished.values()]
}

/**
 * Tests on their way that this note does not list itself: earlier orders, and every test ordered as part
 * of a package, because the server does not tie those to a visit.
 */
export const alreadyOrdered = (labs: LabResult[] = [], encounterId: number | null | undefined) =>
  labs.filter(lab => lab.status === 'Pending' && !lab.result_value && !(encounterId && lab.encounter_id === encounterId))

/** Tests ordered at this visit whose result is already in. */
export const finishedAtVisit = (labs: LabResult[] = [], encounterId: number | null | undefined) =>
  encounterId ? labs.filter(lab => lab.encounter_id === encounterId && !!lab.result_value) : []
