import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { Icons } from '../../components/Icons'
import { Modal, Notice } from '../../components/ui'
import type { ModalProps } from '../../components/ui'
import { cn } from '../../utils/cn'
import { errorText } from './helpers'

interface FormModalProps extends Pick<ModalProps, 'onClose' | 'title' | 'sub' | 'size' | 'children'> {
  /** Text of the main button. */
  save: string
  onSave: () => Promise<unknown>
  /** Message after it worked. Leave out when the request already shows one. */
  done?: string
  /** What to say when it did not work. The dialog stays open with everything typed. */
  failed: string
  disabled?: boolean
  danger?: boolean
}

/** A dialog that saves one thing: closes when it worked, says why when it did not. */
export function FormModal({ save, onSave, done, failed, disabled, danger, children, onClose, ...modal }: FormModalProps) {
  const { t } = useTranslation()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSave()
      if (done) toast.success(done)
      onClose()
    } catch (reason) {
      setError(errorText(reason, failed))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal {...modal} onClose={onClose} keepOpen={!danger} footer={<>
      <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
      <button type="submit" form={id} disabled={busy || disabled} className={cn('btn', danger ? 'btn-danger' : 'btn-primary')}>{busy ? t('common.saving', 'Saving…') : save}</button>
    </>}>
      <form id={id} onSubmit={event => void submit(event)} className="grid gap-4">
        {children}
        {error && <Notice tone="alert" role="alert">{error}</Notice>}
      </form>
    </Modal>
  )
}

/** Asks before something is removed or switched off. */
export function ConfirmModal({ children, ...props }: Omit<FormModalProps, 'danger' | 'size'>) {
  return <FormModal {...props} size="sm" danger><div className="grid gap-3">{children}</div></FormModal>
}

/** Stays in view at the bottom of a long form. Without `onSave` it submits the form around it. */
export function SaveBar({ unsaved, saving, save, error, onSave, onDiscard }: { unsaved: boolean; saving: boolean; save: string; error?: string; onSave?: () => void; onDiscard: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="sticky bottom-0 rounded-b-[10px] border-t border-line bg-sheet px-5 py-3 max-md:px-4">
      {error && <Notice tone="alert" role="alert" className="mb-3">{error}</Notice>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span role="status" className="mr-auto">{unsaved && <span className="status status-now">{Icons.dot}Unsaved changes</span>}</span>
        {unsaved && <button type="button" className="btn btn-quiet" disabled={saving} onClick={onDiscard}>Discard changes</button>}
        <button type={onSave ? 'button' : 'submit'} className="btn btn-primary" disabled={!unsaved || saving} onClick={onSave}>{saving ? t('common.saving', 'Saving…') : save}</button>
      </div>
    </div>
  )
}
