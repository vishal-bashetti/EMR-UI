import type { VitalConfig, VitalEntry } from '../types'

/** Reads "4 - 5.6", "0.6–1.1", "< 100", "> 60". Anything else is not judged. */
export function parseRange(range?: string | null): { low: number | null; high: number | null } | null {
  if (!range) return null
  const between = range.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i)
  if (between) return { low: Number(between[1]), high: Number(between[2]) }
  const under = range.match(/(?:<|≤|up to|below)\s*=?\s*(\d+(?:\.\d+)?)/i)
  if (under) return { low: null, high: Number(under[1]) }
  const over = range.match(/(?:>|≥|above)\s*=?\s*(\d+(?:\.\d+)?)/i)
  if (over) return { low: Number(over[1]), high: null }
  return null
}

/** "12.5 g/dL" is judged by its number, "1:80" is not judged. With "< 100", 100 itself is already too high. */
export function rangeStatus(value?: string | number | null, range?: string | null): 'high' | 'low' | null {
  const limits = parseRange(range)
  const text = String(value ?? '').trim().match(/^(-?\d+(?:\.\d+)?)(?:\s*[a-z%µ].*)?$/i)?.[1]
  if (!limits || !text) return null
  const number = Number(text)
  if (limits.high !== null && (number > limits.high || (number === limits.high && /<(?!\s*=)/.test(range!)))) return 'high'
  if (limits.low !== null && (number < limits.low || (number === limits.low && />(?!\s*=)/.test(range!)))) return 'low'
  return null
}

export type VitalKind = 'bp' | 'pulse' | 'spo2' | 'temp' | 'weight' | 'height' | 'bmi' | 'sugar' | 'other'

/** Vitals are matched by the name the clinic gave them. Their ids differ between clinics. */
export function vitalKind(name: string): VitalKind {
  const text = name.toLowerCase()
  if (/\bbmi\b|body mass/.test(text)) return 'bmi'
  if (/blood pressure|\bbp\b/.test(text)) return 'bp'
  if (/heart rate|pulse|\bhr\b/.test(text)) return 'pulse'
  if (/spo2|sp02|oxygen|saturation/.test(text)) return 'spo2'
  if (/temp/.test(text)) return 'temp'
  if (/weight|\bwt\b/.test(text)) return 'weight'
  if (/height|\bht\b/.test(text)) return 'height'
  if (/sugar|glucose|\brbs\b|\bfbs\b/.test(text)) return 'sugar'
  return 'other'
}

export const vitalUnit = (kind: VitalKind) =>
  ({ bp: 'mmHg', pulse: '/min', spo2: '%', temp: '°F', weight: 'kg', height: 'cm', bmi: '', sugar: 'mg/dL', other: '' })[kind]

/** "Weight (kg)" reads as "Weight", "bmi" as "BMI". Lab names pass through untouched. */
export const vitalLabel = (name: string) => {
  const text = name.replace(/\s*\((cm|kg|lbs?|°?[cf])\)\s*$/i, '')
  // "Heart Rate" becomes "Heart rate". Short forms such as BMI, SpO2 and HbA1c stay as they are.
  return vitalKind(name) === 'bmi' ? 'BMI' : text.split(' ').map((word, index) => index && /^[A-Z][a-z]+$/.test(word) ? word.toLowerCase() : word).join(' ')
}

export interface VitalReading { id: number; kind: VitalKind; label: string; unit: string; value: string | null; previous: string | null }

/** One row per vital the clinic records. A missing reading stays null: never fill it in. */
export function readVitals(configs: VitalConfig[] = [], current: VitalEntry[] = [], previous: VitalEntry[] = []): VitalReading[] {
  const find = (entries: VitalEntry[], id: number) => entries.find(entry => entry.vital_config_id === id)?.value?.trim() || null
  return configs.map(config => {
    const kind = vitalKind(config.name)
    return { id: config.id, kind, label: vitalLabel(config.name), unit: vitalUnit(kind), value: find(current, config.id), previous: find(previous, config.id) }
  })
}

/** "1-0-1-0" is morning, afternoon, evening, night. Three parts could mean either of two things, so those stay as written. */
export function doseFrom(frequency?: string | null) {
  const parts = frequency?.trim().split(/\s*-\s*/)
  if (parts?.length !== 4 || !parts.every(part => /^[\d./½¼]+$/.test(part))) return null
  const [morning, afternoon, evening, night] = parts
  return { morning, afternoon, evening, night }
}

/** Compares names only. It cannot know that two medicines belong to the same family. */
export const matchesAllergy = (medicine: string, allergen: string) => {
  const a = medicine.trim().toLowerCase(), b = allergen.trim().toLowerCase()
  return !!a && !!b && (a.includes(b) || b.includes(a))
}

/** Whole days between a due date and today. Above zero means late. */
export const daysLate = (due?: string | null, today = new Date()) => {
  if (!due) return 0
  const day = new Date(`${due.slice(0, 10)}T00:00:00`), start = new Date(today)
  start.setHours(0, 0, 0, 0)
  return Number.isNaN(+day) ? 0 : Math.round((+start - +day) / 86_400_000)
}
