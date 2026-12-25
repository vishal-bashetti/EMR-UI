import { useState } from 'react'
import { structurePlanText, commitPlanActions, type PlanActionCandidate } from '../api/patientBrain'
import { useQueryClient } from '@tanstack/react-query'
import { fmtDate, plural } from '../utils/format'
import { Icons } from './Icons'
import { Field, Modal, Notice } from './ui'

interface SmartPlanExtractionModalProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
  visitId?: number
  onPlanApplied?: (actions: PlanActionCandidate[]) => void
}

const KINDS: Record<string, string> = {
  continue_medication: 'Medicine, continue', change_medication: 'Medicine, change', stop_medication: 'Medicine, stop',
  investigation: 'Test', referral: 'Referral', follow_up: 'Follow-up',
}
const inDays = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return date }

/** The key drops the text and the items found in it when another patient's chart opens. */
export function SmartPlanExtractionModal(props: SmartPlanExtractionModalProps) {
  return <PlanOrders key={props.patientId} {...props} />
}

function PlanOrders({ isOpen, onClose, patientId, visitId, onPlanApplied }: SmartPlanExtractionModalProps) {
  const queryClient = useQueryClient()
  const [inputText, setInputText] = useState('')
  const [isParsing, setIsParsing] = useState(false)
  /** Null until the text has been read. */
  const [parsedActions, setParsedActions] = useState<PlanActionCandidate[] | null>(null)
  const [isCommitting, setIsCommitting] = useState(false)
  const [failed, setFailed] = useState<'read' | 'save' | null>(null)
  const count = parsedActions?.length ?? 0

  const handleParse = async () => {
    if (!inputText.trim()) return
    setIsParsing(true)
    setFailed(null)
    try {
      const resp = await structurePlanText(patientId, inputText)
      setParsedActions(resp.actions)
    } catch {
      setParsedActions(null)
      setFailed('read')
    } finally {
      setIsParsing(false)
    }
  }

  const handleCommit = async () => {
    if (!parsedActions?.length) return
    setIsCommitting(true)
    setFailed(null)
    try {
      await commitPlanActions(patientId, parsedActions, visitId)
      queryClient.invalidateQueries({ queryKey: ['openLoops', patientId] })
      queryClient.invalidateQueries({ queryKey: ['patientBrain', patientId] })
      if (onPlanApplied) onPlanApplied(parsedActions)
      // Otherwise the same items could be saved a second time.
      setInputText('')
      setParsedActions(null)
      onClose()
    } catch {
      setFailed('save')
    } finally {
      setIsCommitting(false)
    }
  }

  return (
    <Modal open={isOpen} onClose={onClose} title="Orders from your plan" sub="Write the plan the way you would say it. You check what was found before anything is saved." keepOpen={!!inputText.trim()}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        {count
          ? <button type="button" className="btn btn-primary" onClick={handleCommit} disabled={isCommitting}>{Icons.check}{isCommitting ? 'Saving…' : `Save ${plural(count, 'item')}`}</button>
          : <button type="button" className="btn btn-primary" onClick={handleParse} disabled={!inputText.trim() || isParsing}>{Icons.search}{isParsing ? 'Reading…' : 'Find orders'}</button>}
      </>}>
      <Field label="Your plan">
        <textarea className="input" rows={3} data-autofocus readOnly={isParsing || isCommitting} placeholder="Continue medicines, repeat HbA1c after 3 months and review" value={inputText}
          onChange={event => { setInputText(event.target.value); setParsedActions(null); setFailed(null) }} />
      </Field>

      {failed === 'read' && <Notice tone="alert" role="alert" className="mt-4">Could not read the plan. Nothing was saved. Try again.</Notice>}
      {parsedActions && !count && <Notice tone="warn" role="status" className="mt-4">No orders found in this text, and nothing was saved. Say what should happen and when, for example "repeat HbA1c after 3 months".</Notice>}
      {parsedActions && count > 0 && (
        <section className="mt-5">
          <h3 className="text-md">AI draft, check each line before you save</h3>
          <ul className="my-1 divide-y divide-line">
            {parsedActions.map((action, index) => (
              <li key={index} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="font-semibold">{action.description}</p>
                  <p className="text-mute">{[KINDS[action.type] ?? action.type.replace(/_/g, ' '), action.due_in, action.expected_days && `due ${fmtDate(inDays(action.expected_days))}`].filter(Boolean).join(', ')}</p>
                </div>
                <button type="button" className="x-btn flex-none" aria-label={`Leave out: ${action.description}`} disabled={isCommitting} onClick={() => setParsedActions(count > 1 ? parsedActions.filter((_, at) => at !== index) : null)}>{Icons.x}</button>
              </li>
            ))}
          </ul>
          <p className="text-mute">Saving records these in the chart{onPlanApplied && ' and adds them to the advice'}. Tests, referrals and follow-ups also go on the list of things still open. It does not send a lab order or change the prescription.</p>
          {failed === 'save' && <Notice tone="alert" role="alert" className="mt-4">Could not save the plan. Some items may have been saved. Check the things still open before you try again.</Notice>}
        </section>
      )}
    </Modal>
  )
}
