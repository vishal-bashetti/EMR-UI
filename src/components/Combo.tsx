import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '../utils/cn'

export interface ComboOption { key: string; label: string; sub?: ReactNode; end?: ReactNode; group?: string }

interface ComboProps {
  value: string
  onChange: (value: string) => void
  options: ComboOption[]
  onPick: (option: ComboOption) => void
  /** Accessible name. */
  label: string
  placeholder?: string
  inputClassName?: string
  disabled?: boolean
  autoFocus?: boolean
  /** Shown in the list instead of options: nothing found, still looking, could not load. */
  message?: ReactNode
  /** Enter with nothing highlighted. */
  onEnter?: () => void
  onOpen?: () => void
  /** Shown when something was typed but nothing was chosen. It would look as if it had been added. */
  leftover?: string
}

/** A text box with a list under it. Works fully from the keyboard: arrows, Enter, Escape. */
export function Combo({ value, onChange, options, onPick, label, placeholder, inputClassName, disabled, autoFocus, message, onEnter, onOpen, leftover }: ComboProps) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const shown = open && !disabled && (options.length > 0 || !!message)
  const current = active < options.length ? active : -1

  useEffect(() => {
    const onDown = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])
  // The list can open under the edge of the screen: bring all of it into view.
  useEffect(() => { if (shown) list.current?.scrollIntoView({ block: 'nearest' }) }, [shown, options.length])
  useEffect(() => { if (shown) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [shown, current])

  const show = () => { setOpen(true); onOpen?.() }
  const pick = (option: ComboOption) => { onPick(option); setOpen(false); setActive(-1) }

  return (
    <div ref={box} className="relative min-w-0" onBlur={event => { if (event.relatedTarget && !box.current?.contains(event.relatedTarget)) setOpen(false) }}>
      <input type="text" role="combobox" aria-label={label} aria-expanded={shown} aria-controls={id} aria-autocomplete="list" autoComplete="off" autoFocus={autoFocus}
        aria-activedescendant={shown && current >= 0 ? `${id}-${current}` : undefined}
        className={cn('input', inputClassName)} value={value} disabled={disabled} placeholder={placeholder}
        onChange={event => { onChange(event.target.value); setActive(-1); show() }} onFocus={show} onClick={show}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!shown) { show(); return }
            if (options.length) setActive((current + (event.key === 'ArrowDown' ? 1 : current < 0 ? 0 : -1) + options.length) % options.length)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            if (shown && current >= 0) pick(options[current])
            // Where something must be chosen, the first Enter marks the top one and the next takes it.
            else if (leftover && shown && options.length > 1) setActive(0)
            else onEnter?.()
          } else if (event.key === 'Escape' && shown) { event.preventDefault(); event.stopPropagation(); setOpen(false) }
        }} />
      {shown && (
        <ul ref={list} id={id} role="listbox" aria-label={label} className="menu inset-x-0 top-full mt-1 max-h-64 overflow-y-auto">
          {options.map((option, index) => (
            <li key={option.key} role="presentation">
              {option.group && option.group !== options[index - 1]?.group && <p className="px-2.5 pt-2 pb-1 text-sm text-mute">{option.group}</p>}
              <div id={`${id}-${index}`} role="option" aria-selected={index === current} className="menu-item cursor-pointer" onMouseMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => pick(option)}>
                <span className="min-w-0 flex-1"><span className="font-medium">{option.label}</span>{option.sub && <span className="block text-sm text-mute">{option.sub}</span>}</span>
                {option.end && <span className="text-sm text-mute tabular-nums">{option.end}</span>}
              </div>
            </li>
          ))}
          {message && <li className="px-2.5 py-2 text-mute">{message}</li>}
        </ul>
      )}
      {!shown && leftover && value.trim() && <p role="status" className="field-hint !text-warn">{leftover}</p>}
    </div>
  )
}
