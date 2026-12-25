import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { getDocumentationStatus, prepareDocumentation, type DocumentationInput, type DocumentationDraft } from '../api/aiDocumentation'
import { cn } from '../utils/cn'
import { Icons } from './Icons'
import { Field, Notice } from './ui'

/** Sits inside the note, so it has no box of its own. Opening it sends nothing: "Prepare note" does. */
export function ClinicalAiAssistant({ data, onApply, disabled }: { data: DocumentationInput; onApply: (text: string) => void; disabled?: boolean }) {
  const status = useQuery({ queryKey: ['aiDocumentationStatus'], queryFn: getDocumentationStatus, enabled: !disabled })
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DocumentationDraft | null>(null)
  const [draftText, setDraftText] = useState('')
  const [source, setSource] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [applied, setApplied] = useState(false)
  const snapshot = JSON.stringify(data)
  const stale = !!draft && source !== snapshot && !applied

  const generate = async () => {
    setPending(true); setError('')
    const requestedSource = snapshot
    try {
      const result = await prepareDocumentation(data)
      setDraft(result); setSource(requestedSource); setApplied(false)
      setDraftText(`Subjective\n${result.subjective}\n\nObjective\n${result.objective}\n\nAssessment\n${result.assessment}\n\nPlan\n${result.plan}`)
    } catch (failure) {
      const detail: unknown = isAxiosError(failure) ? failure.response?.data?.detail : null
      setError(typeof detail === 'string' && detail ? detail : 'Could not prepare the note. Try again, or write it yourself.')
    } finally { setPending(false) }
  }

  return (
    <div id="visit-section-assistant" className="scroll-mt-4">
      <button type="button" className="btn btn-quiet btn-sm -ml-2" aria-expanded={open} disabled={disabled && !open} onClick={() => setOpen(!open)}>
        Prepare a structured note from what is written
        <span className={cn('[&>svg]:size-4', open && 'rotate-180')}>{Icons.chevronDown}</span>
      </button>
      {open && (
        <div className="mt-1 space-y-3">
          <p className="text-mute">
            {status.data ? status.data.configured
              ? 'Prepare note sends what you entered for this visit to the AI provider your clinic set up. You check the draft before it goes into the record.'
              : 'AI is not set up. Your entries are put in order with a local template, and nothing is sent to an AI provider.'
              : status.isError ? <>Could not check if AI is set up. If it is, Prepare note sends what you entered to the AI provider. <button type="button" className="link" onClick={() => void status.refetch()}>Check again</button></>
              : disabled ? 'Not available, because this visit cannot be edited.' : 'Checking if AI is set up…'}
          </p>
          <button type="button" onClick={generate} disabled={pending || disabled || status.isLoading} className="btn btn-sm">{pending ? 'Preparing note…' : draft ? 'Prepare again' : 'Prepare note'}</button>
          {error && <Notice tone="alert" role="alert">{error}</Notice>}
          {draft && <>
            {draft.missing_sections.length > 0 && <Notice tone="warn" title={`Not documented: ${draft.missing_sections.join(', ')}`}>Add this only if you assessed it.</Notice>}
            <Field label={draft.mode === 'ai' ? 'AI draft, check and correct it before use' : 'Draft from the local template, not written by AI'}
              hint="It is added below what is already in your notes. Diagnoses, prescriptions, orders and signing stay separate.">
              <textarea id="ai-draft-note" className="input" rows={12} value={draftText} onChange={event => setDraftText(event.target.value)} disabled={applied} />
            </Field>
            {stale && <Notice tone="warn" role="status">You changed the visit after this draft was made. Prepare it again before you add it.</Notice>}
            {applied
              ? <p role="status" className="status status-ok">{Icons.check}Added to clinical notes</p>
              : <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={stale || !draftText.trim() || disabled} className="btn btn-sm" onClick={() => { onApply(draftText); setApplied(true) }}>Add reviewed draft to notes</button>
                <span className="text-sm text-mute">Not in the record until you add it</span>
              </div>}
          </>}
        </div>
      )}
    </div>
  )
}
