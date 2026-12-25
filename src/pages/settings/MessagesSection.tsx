import { useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { useClinic, useLoginMessagingProvider, useLogoutMessagingProvider, useMessageBalance, useSyncTemplates, useTemplates, useUpdateClinic } from '../../hooks/useSettings'
import { Field, Loading, LoadError, Notice, Sheet } from '../../components/ui'
import { ConfirmModal, SaveBar } from './parts'
import { clinicToInput, errorText, useUnsaved } from './helpers'
import type { NotificationSettings } from '../../types'
import { Icons } from '../../components/Icons'

interface MessageSettings {
  sms?: boolean
  sms_template_id?: string
  sms_message_id?: string
  whatsapp?: boolean
  whatsapp_template_id?: string
  whatsapp_media_url?: string
  whatsapp_variable_map?: Record<string, string>
  days_early?: number
}
interface SmsTemplate { uuid?: string; message_id?: string | number; message?: string }
interface WhatsappTemplate { template_id?: string | number; id?: string | number; name: string; language: string; body?: string; content?: string }

const MESSAGES = [
  { key: 'appointment_schedule', title: 'Appointment booked', about: 'Date and time, when an appointment is booked.' },
  { key: 'send_prescription', title: 'Prescription', about: 'When a prescription is saved.' },
  { key: 'send_lab_report', title: 'Lab report', about: 'When a lab result is completed.' },
  { key: 'send_followup_reminder', title: 'Follow-up reminder', about: 'Some days before the follow-up date.' },
  { key: 'next_appointment_schedule', title: 'Next appointment date', about: 'The date the patient should come back.' },
  { key: 'treatment_reminder', title: 'Treatment reminder', about: 'For a treatment that is due.' },
]

const PATIENT_FACTS = [
  { value: 'patient_name', label: 'Patient name' },
  { value: 'doctor_name', label: 'Doctor name' },
  { value: 'clinic_name', label: 'Clinic name' },
  { value: 'appointment_date', label: 'Appointment date' },
  { value: 'appointment_time', label: 'Appointment time' },
  { value: 'followup_date', label: 'Follow-up date' },
  { value: 'prescription_pdf_url', label: 'Link to the prescription PDF' },
  { value: 'lab_report_pdf_url', label: 'Link to the lab report PDF' },
]
const factOptions = PATIENT_FACTS.map(fact => <option key={fact.value} value={fact.value}>{fact.label}</option>)

const smsId = (template: SmsTemplate) => template.uuid || String(template.message_id)
const whatsappId = (template: WhatsappTemplate) => String(template.template_id || template.id)
const shorten = (text: string) => text.length > 50 ? `${text.slice(0, 50)}…` : text
/** The names between {{ }} in a template, once each. */
const placeholders = (text = '') => [...new Set([...text.matchAll(/\{\{([^}]+)\}\}/g)].map(match => match[1]))]

/** One kind of message: which channels it goes out on and with which template. */
function MessageRow({ title, about, settings, onChange, sms, whatsapp, isLoading, extra }: {
  title: string; about: string; settings: MessageSettings; onChange: (changes: MessageSettings) => void; sms: SmsTemplate[]; whatsapp: WhatsappTemplate[]; isLoading: boolean; extra?: ReactNode
}) {
  const id = useId()
  const template = whatsapp.find(item => whatsappId(item) === String(settings.whatsapp_template_id))
  const text = template?.body || template?.content
  const unlisted = (chosen: string | undefined, known: boolean) => chosen && !known ? <option value={chosen}>{isLoading ? 'Loading the templates…' : `Template ${chosen} (not in the list)`}</option> : null

  const chooseSms = (value: string) => {
    const messageId = sms.find(item => smsId(item) === value)?.message_id
    onChange({ sms_template_id: value, ...(messageId ? { sms_message_id: String(messageId) } : {}) })
  }

  return (
    <div role="group" aria-labelledby={id} className="border-t border-line px-5 py-4 max-md:px-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div><h3 id={id}>{title}</h3><p className="text-mute">{about}</p></div>
        {extra}
      </div>
      <div className="mt-3 grid gap-x-8 gap-y-4 md:grid-cols-2">
        <div>
          <label className="check"><input type="checkbox" checked={settings.sms || false} onChange={event => onChange({ sms: event.target.checked })} />Send by SMS</label>
          {settings.sms && (
            <div className="mt-3 grid gap-3">
              <Field label="SMS template" hint={!settings.sms_template_id || !settings.sms_message_id ? 'Nothing is sent until a template and a message ID are set.' : undefined}>
                <select className="input" value={settings.sms_template_id || ''} onChange={event => chooseSms(event.target.value)}>
                  <option value="">Choose a template</option>
                  {unlisted(settings.sms_template_id, sms.some(item => smsId(item) === settings.sms_template_id))}
                  {sms.map(item => <option key={smsId(item)} value={smsId(item)}>{[item.message_id, shorten(item.message || smsId(item))].filter(Boolean).join(': ')}</option>)}
                </select>
              </Field>
              <Field label="Message ID"><input className="input" value={settings.sms_message_id || ''} onChange={event => onChange({ sms_message_id: event.target.value })} placeholder="e.g. 12564" /></Field>
            </div>
          )}
        </div>
        <div>
          <label className="check"><input type="checkbox" checked={settings.whatsapp || false} onChange={event => onChange({ whatsapp: event.target.checked })} />Send by WhatsApp</label>
          {settings.whatsapp && (
            <div className="mt-3 grid gap-3">
              <Field label="WhatsApp template" hint={settings.whatsapp_template_id ? text : 'Nothing is sent until a template is chosen.'}>
                <select className="input" value={settings.whatsapp_template_id || ''} onChange={event => onChange({ whatsapp_template_id: event.target.value, whatsapp_variable_map: {} })}>
                  <option value="">Choose a template</option>
                  {unlisted(settings.whatsapp_template_id, !!template)}
                  {whatsapp.map(item => <option key={whatsappId(item)} value={whatsappId(item)}>{item.name} ({item.language})</option>)}
                </select>
              </Field>
              {placeholders(text).map(name => (
                <Field key={name} label={`Fill {{${name}}} with`}>
                  <select className="input" value={settings.whatsapp_variable_map?.[name] || ''} onChange={event => onChange({ whatsapp_variable_map: { ...settings.whatsapp_variable_map, [name]: event.target.value } })}>
                    <option value="">Choose what to fill in</option>
                    {factOptions}
                  </select>
                </Field>
              ))}
              {settings.whatsapp_template_id && (
                <Field label="Attached file">
                  <select className="input" value={settings.whatsapp_media_url || ''} onChange={event => onChange({ whatsapp_media_url: event.target.value })}>
                    <option value="">None</option>
                    {factOptions}
                  </select>
                </Field>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function ConnectProvider() {
  const { t } = useTranslation()
  const login = useLoginMessagingProvider()
  const [form, setForm] = useState({ email: '', password: '', expires_in: '30d' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }))
  const connect = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    try {
      await login.mutateAsync(form)
      toast.success(t('settings.connected', 'Messaging provider connected'))
    } catch (reason) {
      setError(errorText(reason, t('common.error', 'Could not connect.')))
    }
  }
  return (
    <Sheet title={t('settings.connectProvider', 'Connect the messaging provider')} sub={t('settings.connectProviderDesc', 'Needed before patients can get SMS or WhatsApp messages. Sign in with the account the provider gave you.')}>
      <form onSubmit={event => void connect(event)} className="sheet-pad grid max-w-md gap-4">
        <Field label={t('common.email', 'Email')} required><input type="email" className="input" autoComplete="off" value={form.email} onChange={set('email')} /></Field>
        <Field label={t('common.password', 'Password')} required><input type="password" className="input" autoComplete="new-password" value={form.password} onChange={set('password')} /></Field>
        <Field label={t('settings.expiresIn', 'Stay connected for')}>
          <select className="input" value={form.expires_in} onChange={set('expires_in')}>
            <option value="30d">30 days</option>
            <option value="1y">1 year</option>
            <option value="never">No end date</option>
          </select>
        </Field>
        {error && <Notice tone="alert" role="alert">{error}</Notice>}
        <button type="submit" className="btn btn-primary justify-self-start" disabled={login.isPending || !form.email || !form.password}>{Icons.check}{login.isPending ? t('common.connecting', 'Connecting…') : t('settings.connect', 'Connect provider')}</button>
      </form>
    </Sheet>
  )
}

export default function MessagesSection({ onUnsaved }: { onUnsaved?: (unsaved: boolean) => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const clinic = useClinic()
  const connected = !!clinic.data?.is_messaging_authenticated
  const templates = useTemplates(connected)
  const balance = useMessageBalance(connected)
  const updateClinic = useUpdateClinic()
  const logout = useLogoutMessagingProvider()
  const syncTemplates = useSyncTemplates()
  const [draft, setDraft] = useState<NotificationSettings | null>(null)
  const [error, setError] = useState('')
  const [disconnecting, setDisconnecting] = useState(false)

  const saved = clinic.data && clinicToInput(clinic.data)
  const settings: NotificationSettings = draft ?? saved?.notification_settings ?? {}
  const unsaved = !!draft && JSON.stringify(draft) !== JSON.stringify(saved?.notification_settings)
  useUnsaved(unsaved, onUnsaved)

  const title = 'Messages to patients'
  // Which of the two forms it will be is not known yet, so neither gets its title.
  if (clinic.isPending) return <Sheet title={<span aria-hidden="true" className="skeleton h-4 w-52" />}><Loading rows={6} label="Loading message settings…" /></Sheet>
  if (!saved) return <Sheet title={title}><LoadError what="the message settings" onRetry={() => void clinic.refetch()} /></Sheet>
  if (!connected) return <ConnectProvider />

  const sms: SmsTemplate[] = Array.isArray(templates.data?.sms?.data) ? templates.data.sms.data.flatMap((sender: { templates?: SmsTemplate[] }) => sender.templates || []) : []
  const whatsapp: WhatsappTemplate[] = Array.isArray(templates.data?.whatsapp) ? templates.data.whatsapp : templates.data?.whatsapp?.data || templates.data?.whatsapp?.templates || []
  const change = (key: string, changes: MessageSettings) => setDraft({ ...settings, [key]: { ...settings[key], ...changes } })
  const daysEarly = settings.send_followup_reminder?.days_early ?? 1

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    try {
      const result = await updateClinic.mutateAsync({ ...saved, notification_settings: settings })
      queryClient.setQueryData(['clinic'], result)
      // Something typed while it was being saved stays.
      setDraft(current => current === draft ? null : current)
      toast.success(t('common.saved', 'Message settings saved'))
    } catch (reason) {
      setError(errorText(reason, 'Could not save the message settings.'))
    }
  }
  const sync = () => syncTemplates.mutate(undefined, { onSuccess: () => toast.success('Templates updated') })

  return (
    <Sheet title={title} sub="Which SMS and WhatsApp messages go to patients, and the template each one uses."
      actions={<>
        <button type="button" className="btn btn-sm" disabled={syncTemplates.isPending} onClick={sync}>{Icons.refresh}{syncTemplates.isPending ? 'Updating…' : 'Update templates'}</button>
        <button type="button" className="btn btn-danger btn-sm" onClick={() => setDisconnecting(true)}>{Icons.ban}{t('settings.disconnectProvider', 'Disconnect provider')}</button>
      </>}>
      <form onSubmit={event => void save(event)}>
        <div className="flex flex-wrap items-start gap-x-10 gap-y-4 px-5 pb-5 max-md:px-4">
          <Field label="SMS sender ID" hint="Without it no SMS is sent. It is registered with the provider (DLT)." className="w-full max-w-sm">
            <input className="input" value={settings.sms_sender_id || ''} onChange={event => setDraft({ ...settings, sms_sender_id: event.target.value })} placeholder="e.g. SKFBMR" />
          </Field>
          <div>
            <p className="field-label">Messages left</p>
            {balance.isPending ? <p role="status"><span className="sr-only">Checking…</span><span aria-hidden="true" className="skeleton my-1 h-5 w-16" /></p>
              : balance.isError ? <p className="text-warn">Could not check. <button type="button" className="link" onClick={() => void balance.refetch()}>Try again</button></p>
              : <p className="text-xl font-semibold tabular-nums">{balance.data?.remaining_messages ?? balance.data?.balance ?? balance.data?.credits ?? JSON.stringify(balance.data)}</p>}
          </div>
        </div>
        {templates.isError && <LoadError what="the templates, so none can be chosen now" onRetry={() => void templates.refetch()} />}
        {MESSAGES.map(message => (
          <MessageRow key={message.key} title={message.title} about={message.about} settings={settings[message.key] || {}} onChange={changes => change(message.key, changes)} sms={sms} whatsapp={whatsapp} isLoading={templates.isPending}
            extra={message.key === 'send_followup_reminder' && (
              <label className="flex items-center gap-2 text-base">Days before
                <input type="number" min={1} max={30} required className="input !w-20" value={daysEarly || ''} onChange={event => change(message.key, { days_early: Number(event.target.value) })} />
              </label>
            )} />
        ))}
        <SaveBar unsaved={unsaved} saving={updateClinic.isPending} save="Save message settings" error={error} onDiscard={() => { setDraft(null); setError('') }} />
      </form>
      {disconnecting && (
        <ConfirmModal icon={Icons.ban} title="Disconnect the messaging provider?" save={t('settings.disconnectProvider', 'Disconnect provider')} done={t('settings.disconnected', 'Messaging provider disconnected')} onClose={() => setDisconnecting(false)}
          onSave={async () => { await logout.mutateAsync(); setDraft(null) }} failed="Could not disconnect.">
          <p>{t('settings.confirmDisconnect', 'Patients get no SMS or WhatsApp messages until you connect again.')}{unsaved && ' Your unsaved changes on this page are lost.'}</p>
        </ConfirmModal>
      )}
    </Sheet>
  )
}
