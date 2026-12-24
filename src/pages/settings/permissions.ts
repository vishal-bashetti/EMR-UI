import type { Permission } from '../../types'

const SUBJECTS: Record<string, string> = {
  patients: 'Patients', appointments: 'Appointments', clinical: 'Clinical records', templates: 'Note templates', pharmacy: 'Pharmacy',
  billing: 'Billing', dashboard: 'Clinic totals', settings: 'Clinic settings', users: 'People and access',
}
const ACTIONS: Record<string, string> = { view: 'view', manage: 'change', delete: 'delete' }

/** What each permission lets a person do, in the clinic's words. */
const WORDING: Record<string, string> = {
  view_patients: 'See patients and their details',
  manage_patients: 'Add, edit and remove patients',
  view_appointments: 'See the queue and the calendar',
  manage_appointments: 'Book, check in, move and cancel appointments',
  view_clinical: 'See visits, prescriptions, allergies and lab results',
  manage_clinical: 'Write consultations, prescriptions and lab orders, edit the drug and lab lists',
  view_templates: 'Use note templates',
  manage_templates: 'Add, edit and remove note templates',
  view_pharmacy: 'See the pharmacy queue',
  manage_pharmacy: 'Update pharmacy orders',
  view_billing: 'See bills and reports',
  manage_billing: 'Create bills and take payments',
  delete_billing: 'Delete bills',
  view_dashboard: 'See clinic totals',
  manage_settings: 'Change clinic details, messages, holidays and pickup slots',
  manage_users: 'Add people, change roles and connect the lab system',
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const split = (name: string) => {
  const [, action, subject] = name.match(/^(view|manage|delete)_(.+)$/) ?? []
  return { action: ACTIONS[action], subject }
}
const subjectName = (name: string) => {
  const { subject } = split(name)
  return subject ? SUBJECTS[subject] ?? sentence(subject.replace(/_/g, ' ')) : 'Other'
}

export const permissionText = (permission: Permission) =>
  permission.description || WORDING[permission.name] || sentence(permission.name.replace(/_/g, ' '))

/** Permissions by what they are about, in the order the clinic works; ones this app does not know come last. */
export const groupPermissions = (permissions: Permission[]) => {
  const groups = new Map<string, Permission[]>(Object.values(SUBJECTS).map(name => [name, []]))
  for (const permission of permissions) groups.set(subjectName(permission.name), [...groups.get(subjectName(permission.name)) ?? [], permission])
  const order = Object.keys(ACTIONS)
  return [...groups].filter(([, items]) => items.length).map(([subject, items]) => ({
    subject,
    items: items.sort((a, b) => order.indexOf(a.name.split('_')[0]) - order.indexOf(b.name.split('_')[0])),
  }))
}

/** "Patients: view, change" for every subject a role can reach. */
export const roleSummary = (permissions: Permission[]) => groupPermissions(permissions).map(({ subject, items }) => ({
  subject,
  actions: items.map(item => split(item.name).action ?? permissionText(item)).join(', '),
}))
