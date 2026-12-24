import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { useClinic, useUpdateClinic, useUploadClinicLogo } from '../../hooks/useSettings'
import { Field, Loading, LoadError, Sheet } from '../../components/ui'
import { cn } from '../../utils/cn'
import { SaveBar } from './parts'
import { clinicToInput, errorText, useUnsaved } from './helpers'
import type { Clinic, ClinicInput } from '../../types'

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

function Logo({ clinic }: { clinic: Clinic }) {
  const { t } = useTranslation()
  const upload = useUploadClinicLogo()
  const [error, setError] = useState('')
  const [brokenPath, setBrokenPath] = useState('')
  const path = clinic.logo_path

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
        {path && brokenPath === path ? <span className="bg-sheet p-1 text-sm text-warn">Could not load the logo</span>
          : <img src={path ? `/api/${path.replace(/\\/g, '/')}` : '/logo.png'} alt={path ? 'Clinic logo' : 'Default logo'} className="size-full object-contain" onError={() => setBrokenPath(path ?? '')} />}
      </div>
      <div className="min-w-0">
        <h3>{t('settings.clinicLogo', 'Clinic logo')}</h3>
        <p className="mb-2.5 text-mute">{path ? 'Shown in the menu and on printed reports.' : 'You are using the default logo. Yours shows in the menu and on printed reports.'}</p>
        <label className={cn('btn focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pen', upload.isPending ? 'opacity-45' : 'cursor-pointer')}>
          {upload.isPending ? t('common.uploading', 'Uploading…') : t('settings.uploadLogo', 'Upload logo')}
          <input type="file" accept="image/*" className="sr-only" disabled={upload.isPending} onChange={event => void change(event)} />
        </label>
        {error && <p role="alert" className="field-error">{error}</p>}
      </div>
    </div>
  )
}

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
  if (clinic.isPending) return <Sheet title={title}><Loading rows={6} label="Loading clinic details…" /></Sheet>
  if (!clinic.data || !form) return <Sheet title={title}><LoadError what="the clinic details" onRetry={() => void clinic.refetch()} /></Sheet>

  const set = (key: keyof ClinicInput) => (event: ChangeEvent<HTMLInputElement>) => setDraft(current => ({ ...current, [key]: event.target.value }))
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    try {
      const result = await updateClinic.mutateAsync(form)
      queryClient.setQueryData(['clinic'], result)
      setDraft({})
      toast.success(t('common.saved', 'Clinic details saved'))
    } catch (reason) {
      setError(errorText(reason, 'Could not save the clinic details.'))
    }
  }

  return (
    <Sheet title={title} sub="Printed on lab reports and shown on the sign-in page and in the menu.">
      <Logo clinic={clinic.data} />
      <form onSubmit={event => void save(event)}>
        <div className="grid max-w-3xl gap-4 border-t border-line px-5 py-5 max-md:px-4 md:grid-cols-2">
          <Field label={t('settings.clinicName', 'Clinic name')} required className="md:col-span-2"><input className="input" value={form.name} onChange={set('name')} /></Field>
          <Field label={t('settings.address', 'Address')} required className="md:col-span-2"><input className="input" value={form.address} onChange={set('address')} /></Field>
          <Field label={t('settings.phone', 'Phone')}><input type="tel" className="input" value={form.phone} onChange={set('phone')} /></Field>
          <Field label={t('settings.whatsapp', 'WhatsApp')}><input type="tel" className="input" value={form.whatsapp} onChange={set('whatsapp')} /></Field>
          <Field label={t('settings.supportEmail', 'Email')}><input type="email" className="input" value={form.support_email} onChange={set('support_email')} /></Field>
          <Field label={t('settings.website', 'Website')}><input type="url" className="input" value={form.website} onChange={set('website')} placeholder="https://" /></Field>
          <Field label={t('settings.appLink', 'Patient app link')} className="md:col-span-2"><input type="url" className="input" value={form.app_link} onChange={set('app_link')} placeholder="https://" /></Field>
        </div>
        <SaveBar unsaved={unsaved} saving={updateClinic.isPending} save="Save clinic details" error={error} onDiscard={() => { setDraft({}); setError('') }} />
      </form>
    </Sheet>
  )
}
