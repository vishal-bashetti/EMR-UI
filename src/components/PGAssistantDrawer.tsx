import { useState, useEffect, useEffectEvent, useRef } from 'react'
import { askPGAssistant, type PGResponse } from '../api/patientBrain'
import { fmtDate, fmtTime } from '../utils/format'
import { Loading, LoadError, Modal } from './ui'

interface PGAssistantDrawerProps {
  isOpen: boolean
  onClose: () => void
  patientId: number
  patientName: string
  opdNumber?: string | null
  initialQuestion?: string
}

interface Turn { id: number; question: string; askedAt: Date; answer?: PGResponse; failed?: boolean }

const SUGGESTIONS = [
  'What changed since last visit?',
  'Why were medicines stopped or changed?',
  'What clinical actions are pending?',
  'Summarize recent lab trends',
  'How has glycemic control been?',
]

/** The server writes facts as "• 12 Dec 2026: 5 mg -> 10 mg". */
const plain = (fact: string) => fact.replace(/^•\s*/, '').replace(/\s*->\s*/g, ' to ')

function Answer({ answer }: { answer: PGResponse }) {
  return (
    <div className="mt-2 space-y-3">
      <div>
        <h4 className="text-sm text-mute">From the record</h4>
        <ul className="space-y-1 tabular-nums">{answer.facts.map((fact, index) => <li key={index}>{plain(fact)}</li>)}</ul>
      </div>
      {answer.pg_observations.length > 0 && (
        <div>
          <h4 className="text-sm text-mute">Assistant's comment, a draft to check</h4>
          <p>{answer.pg_observations.join(' ')}</p>
        </div>
      )}
      {answer.sources.length > 0 && (
        <div className="text-sm text-mute">
          <h4>Sources</h4>
          <ul>{answer.sources.map((source, index) => <li key={index}>{source.label}{source.date && `, ${fmtDate(source.date, source.date)}`}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

/** The key starts an empty conversation for each patient, so answers never appear under another name. */
export function PGAssistantDrawer(props: PGAssistantDrawerProps) {
  return <Conversation key={props.patientId} {...props} />
}

function Conversation({ isOpen, onClose, patientId, patientName, opdNumber, initialQuestion }: PGAssistantDrawerProps) {
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const lastTurn = useRef<HTMLElement>(null)
  const isLoading = turns.some(turn => !turn.answer && !turn.failed)

  const ask = async (text: string) => {
    const asked = text.trim()
    if (!asked || isLoading) return
    const id = Date.now()
    const update = (result: Partial<Turn>) => setTurns(all => all.map(turn => turn.id === id ? { ...turn, ...result } : turn))
    // Asking again replaces the attempt that failed.
    setTurns(all => [...all.filter(turn => !(turn.failed && turn.question === asked)), { id, question: asked, askedAt: new Date() }])
    setQuestion('')
    try {
      update({ answer: await askPGAssistant(patientId, asked) })
    } catch {
      update({ failed: true })
    }
  }

  const askOnOpen = useEffectEvent((text: string) => { void ask(text) })
  useEffect(() => {
    if (!isOpen || !initialQuestion) return
    const start = window.setTimeout(() => askOnOpen(initialQuestion))
    return () => window.clearTimeout(start)
  }, [isOpen, initialQuestion])

  useEffect(() => {
    lastTurn.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [turns, isOpen])

  return (
    <Modal open={isOpen} onClose={onClose} placement="side" title="Ask about this patient" sub={[patientName, opdNumber].filter(Boolean).join(', ')} keepOpen={!!question.trim()}
      footer={
        <form className="flex w-full gap-2" onSubmit={event => { event.preventDefault(); void ask(question) }}>
          <input type="text" className="input" data-autofocus aria-label="Your question" placeholder="Type a question" value={question} onChange={event => setQuestion(event.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!question.trim() || isLoading}>Ask</button>
        </form>
      }>
      <div role="log" aria-live="polite">
        {!turns.length && <p className="text-mute">Answers are looked up in this patient's record: results, medicines, changes and things still open. Check them before you act on them.</p>}
        {turns.map((turn, index) => (
          <section key={turn.id} ref={index === turns.length - 1 ? lastTurn : undefined} className="border-t border-line py-4 first:border-t-0 first:pt-0">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="text-md">{turn.question}</h3>
              <span className="flex-none text-sm text-mute tabular-nums">{fmtTime(turn.askedAt)}</span>
            </div>
            {turn.answer ? <Answer answer={turn.answer} />
              : turn.failed ? <LoadError what="an answer" onRetry={() => void ask(turn.question)} className="mx-0 mt-2 mb-0" />
              : <Loading rows={2} label="Looking in the record…" className="px-0 pb-0" />}
          </section>
        ))}
      </div>
      <div role="group" aria-label="Suggested questions" className="mt-4 flex flex-wrap gap-2">
        {SUGGESTIONS.map(text => <button key={text} type="button" className="pick" disabled={isLoading} onClick={() => void ask(text)}>{text}</button>)}
      </div>
    </Modal>
  )
}
