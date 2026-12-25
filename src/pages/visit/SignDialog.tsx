import { useState } from 'react'
import type { ReactNode } from 'react'
import { AllergyStatus } from '../../components/AllergyStatus'
import type { AllergyStatusProps } from '../../components/AllergyStatus'
import { Modal, Notice } from '../../components/ui'
import type { findConflicts } from './copied'
import { Icons } from '../../components/Icons'

/** The last look before the note is locked: what it says, what clashes, what is missing. */
export function SignDialog({ patientName, lines, missing, noDose, conflicts, allergies, canSign, isPending, onSign, onWait, onClose }: {
  patientName: string
  lines: { mark: string; text: string }[]
  missing: string[]
  noDose: string[]
  conflicts: ReturnType<typeof findConflicts>
  allergies: AllergyStatusProps
  canSign: boolean; isPending: boolean
  onSign: () => void; onWait: () => void; onClose: () => void
}) {
  const [checked, setChecked] = useState(false)
  const blocked = conflicts.length > 0 && !checked
  const footer: ReactNode = <>
    <button type="button" className="btn btn-quiet mr-auto" onClick={onClose}>Back to note</button>
    <button type="button" className="btn" disabled={isPending} onClick={onWait}>{Icons.clock}Save and wait for results</button>
    <button type="button" className="btn btn-primary" disabled={isPending || !canSign || blocked} onClick={onSign}>{Icons.lock}Sign and lock</button>
  </>
  return (
    <Modal onClose={onClose} keepOpen size="md" title={`Sign the note for ${patientName}?`} sub="Signing locks it. Later corrections are added underneath, the note itself stays as it is." footer={footer}>
      <dl className="mt-1 grid grid-cols-[42px_minmax(0,1fr)] gap-y-2">
        {lines.map(line => <div key={line.mark} className="contents"><dt className="font-semibold">{line.mark}</dt><dd>{line.text || <span className="text-mute">Nothing written</span>}</dd></div>)}
      </dl>
      <div className="mt-4 grid gap-2.5">
        {conflicts.length > 0 ? (
          <Notice tone="alert" role="alert" title={conflicts.map(({ medicine, allergy }) => `${medicine.name} matches the allergy to ${allergy.allergen}`).join('. ')}>
            <label className="check mt-2"><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />I have checked this and still want to prescribe it</label>
          </Notice>
        ) : <Notice tone="warn"><AllergyStatus {...allergies} /></Notice>}
        {noDose.length > 0 && <Notice tone="warn" title={`No dose written for ${noDose.join(', ')}`}>The patient will not know when to take it. Go back to add it, or explain it in the note.</Notice>}
        {missing.length > 0 && <Notice title={`Not written: ${missing.join(', ')}`}>You can sign without it.</Notice>}
        {!canSign && <Notice title="Only the doctor of this visit can sign it">You can save it to wait for results.</Notice>}
      </div>
    </Modal>
  )
}
