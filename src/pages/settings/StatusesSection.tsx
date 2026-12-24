import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppointmentStatuses, useCreateAppointmentStatus } from '../../hooks/useAppointments'
import { Icons } from '../../components/Icons'
import { Empty, Field, Loading, LoadError, Sheet } from '../../components/ui'
import { FormModal } from './parts'

function StatusModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const createStatus = useCreateAppointmentStatus()
  const [form, setForm] = useState({ name: '', color: '#3b82f6' })
  return (
    <FormModal title={t('settings.addStatus')} sub="A status cannot be renamed or removed here later." size="sm" onClose={onClose}
      onSave={() => createStatus.mutateAsync({ name: form.name, color: form.color, is_active: 1 })} save={t('settings.addStatus')} done="Status added" failed="Could not add the status.">
      <Field label={t('settings.statusName')} required><input data-autofocus className="input" value={form.name} placeholder={t('settings.statusNamePlaceholder')} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} /></Field>
      <Field label={t('settings.color')} hint="Marks these appointments in the calendar."><input type="color" className="input !w-20 !p-1" value={form.color} onChange={event => setForm(current => ({ ...current, color: event.target.value }))} /></Field>
    </FormModal>
  )
}

export default function StatusesSection({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const statuses = useAppointmentStatuses()
  const [adding, setAdding] = useState(false)
  return (
    <Sheet title={statuses.data ? t('settings.statusesCount', { count: statuses.data.length }) : t('settings.tabStatuses')} sub="The choices when someone sets the status of an appointment."
      actions={canEdit && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>{Icons.plus}{t('settings.addStatus')}</button>}>
      {statuses.isPending ? <Loading rows={4} label="Loading statuses…" />
        : statuses.isError ? <LoadError what="the statuses" onRetry={() => void statuses.refetch()} />
        : statuses.data.length === 0 ? <Empty title={t('settings.noStatuses')} />
        : (
          <table className="data-table">
            <thead><tr><th>{t('settings.colStatusName')}</th><th>{t('settings.colColor')}</th></tr></thead>
            <tbody>
              {statuses.data.map(status => (
                <tr key={status.id}>
                  <td><span className="font-semibold">{status.name}</span>{!status.is_active && <span className="tag ml-2">{t('common.inactive')}</span>}</td>
                  <td>{status.color
                    ? <span className="inline-flex items-center gap-2 text-mute"><span aria-hidden="true" className="size-4 rounded-full border border-line-strong" style={{ background: status.color }} />{status.color}</span>
                    : <span className="text-mute">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {adding && <StatusModal onClose={() => setAdding(false)} />}
    </Sheet>
  )
}
