import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { useClinic, useUpdateClinic, useUploadClinicLogo } from '../../hooks/useSettings'
import { Field, LoadError, Sheet } from '../../components/ui'
import { cn } from '../../utils/cn'
import { FieldLoading, SaveBar } from './parts'
import { clinicToInput, errorText, useUnsaved } from './helpers'
import type { Clinic, ClinicInput } from '../../types'
import { Icons } from '../../components/Icons'

const MAX_LOGO = 500

/** Shrinks the picture to at most 500 by 500 and saves it as JPEG. */
const compressImage = (file: File): Promise<File> => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onerror = reject
  reader.onload = () => {
    const image = new Image()
    image.onerror = reject
    image.onload = () => {
      const scale = Math.min(1, MAX_LOGO / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = image.width * scale
      canvas.height = image.height * scale
      const context = canvas.getContext('2d')
      if (context) {
        // JPEG has no transparency: without this, clear areas turn black.
        context.fillStyle = 'white'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
      }
      canvas.toBlob(blob => blob
        ? resolve(new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg', lastModified: Date.now() }))
        : reject(new Error('Compression failed')), 'image/jpeg', 0.8)
    }
    image.src = String(reader.result)
  }
  reader.readAsDataURL(file)
})

function Logo({ clinic }: { clinic?: Clinic }) {
  const { t } = useTranslation()
  const upload = useUploadClinicLogo()
  const [error, setError] = useState('')
  const [brokenPath, setBrokenPath] = useState('')
  const path = clinic?.logo_path

  const change = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    setError('')
    try {
      await upload.mutateAsync(await compressImage(file))
      toast.success('Logo uploaded')
    } catch (reason) {
      setError(errorText(reason, 'Could not upload the logo. Choose a PNG or JPEG picture.'))
    } finally {
      input.value = ''
    }
  }

  return (
    <div className="flex items-center gap-5 px-5 pb-5 max-md:px-4">
      {/* Logos are drawn for white paper, so the box stays white in the dark theme. */}
      <div className="grid size-24 flex-none place-items-center overflow-hidden rounded-md border border-line bg-white text-center">
        {!clinic ? <span aria-hidden="true" className="skeleton size-full" /> : path && brokenPath === path ? <span className="bg-sheet p-1 text-sm text-warn">Could not load the logo</span>
          : <img src={path ? `/api/${path.replace(/\\/g, '/')}` : '/logo.png'} alt={path ? 'Clinic logo' : 'Default logo'} className="size-full object-contain" onError={() => setBrokenPath(path ?? '')} />}
      </div>
      <div className="min-w-0">
        <h3>{t('settings.clinicLogo', 'Clinic logo')}</h3>
        <p className="mb-2.5 min-h-[1lh] text-mute">{!clinic ? '' : path ? 'Shown in the menu and on printed reports.' : 'You are using the default logo. Yours shows in the menu and on printed reports.'}</p>
        <label className={cn('btn focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pen', upload.isPending ? 'opacity-45' : 'cursor-pointer')}>
          {Icons.upload}{upload.isPending ? t('common.uploading', 'Uploading…') : t('settings.uploadLogo', 'Upload logo')}
          <input type="file" accept="image/*" className="sr-only" disabled={!clinic || upload.isPending} onChange={event => void change(event)} />
        </label>
        {error && <p role="alert" className="field-error">{error}</p>}
      </div>
    </div>
  )
}

const FIELDS: { key: Exclude<keyof ClinicInput, 'notification_settings'>; labelKey: string; label: string; isWide?: boolean; required?: boolean; type?: string; placeholder?: string }[] = [
  { key: 'name', labelKey: 'settings.clinicName', label: 'Clinic name', isWide: true, required: true },
  { key: 'address', labelKey: 'settings.address', label: 'Address', isWide: true, required: true },
  { key: 'phone', labelKey: 'settings.phone', label: 'Phone', type: 'tel' },
  { key: 'whatsapp', labelKey: 'settings.whatsapp', label: 'WhatsApp', type: 'tel' },
  { key: 'support_email', labelKey: 'settings.supportEmail', label: 'Email', type: 'email' },
  { key: 'website', labelKey: 'settings.website', label: 'Website', type: 'url', placeholder: 'https://' },
  { key: 'app_link', labelKey: 'settings.appLink', label: 'Patient app link', isWide: true, type: 'url', placeholder: 'https://' },
]

export default function ClinicSection({ onUnsaved }: { onUnsaved?: (unsaved: boolean) => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const clinic = useClinic()
  const updateClinic = useUpdateClinic()
  const [draft, setDraft] = useState<Partial<ClinicInput>>({})
  const [error, setError] = useState('')
  const saved = clinic.data && clinicToInput(clinic.data)
  const form = saved && { ...saved, ...draft }
  const unsaved = !!saved && (Object.keys(draft) as (keyof ClinicInput)[]).some(key => draft[key] !== saved[key])
  useUnsaved(unsaved, onUnsaved)

  const title = t('settings.tabClinic', 'Clinic details')
  if (clinic.isError && !clinic.data) return <Sheet title={title}><LoadError what="the clinic details" onRetry={() => void clinic.refetch()} /></Sheet>

  const set = (key: keyof ClinicInput) => (event: ChangeEvent<HTMLInputElement>) => setDraft(current => ({ ...current, [key]: event.target.value }))
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    setError('')
    try {
      const result = await updateClinic.mutateAsync(form)
      queryClient.setQueryData(['clinic'], result)
      // Only what was sent. Something typed while it was being saved stays.
      setDraft(current => Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== form[key as keyof ClinicInput])))
      toast.success(t('common.saved', 'Clinic details saved'))
    } catch (reason) {
      setError(errorText(reason, 'Could not save the clinic details.'))
    }
  }

  return (
    <Sheet title={title} sub="Printed on lab reports and shown on the sign-in page and in the menu.">
      <Logo clinic={clinic.data} />
      <form onSubmit={event => void save(event)}>
        <div className="border-t border-line px-5 py-5 max-md:px-4"><div className="grid max-w-3xl gap-4 md:grid-cols-2">
          {!form ? <><p role="status" className="sr-only">Loading clinic details…</p>{FIELDS.map(field => <FieldLoading key={field.key} label={t(field.labelKey, field.label)} required={field.required} className={cn(field.isWide && 'md:col-span-2')} />)}</>
            : FIELDS.map(({ key, labelKey, label, isWide, ...input }) => <Field key={key} label={t(labelKey, label)} required={input.required} className={cn(isWide && 'md:col-span-2')}><input className="input" {...input} value={form[key]} onChange={set(key)} /></Field>)}
        </div></div>
        <SaveBar unsaved={unsaved} saving={updateClinic.isPending} save="Save clinic details" error={error} onDiscard={() => { setDraft({}); setError('') }} />
      </form>
    </Sheet>
  )
}
