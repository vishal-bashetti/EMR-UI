import { useEffect, useRef, useState } from 'react'
import { Combo } from './Combo'

interface SuggestionItem {
  text: string
  count: number
}

/** Free text, with what this clinic wrote most often offered as you type. */
export function SuggestionInput({ value, onChange, fetchSuggestions, className, placeholder, disabled, label, autoFocus, onEnter }: {
  value: string
  onChange: (val: string) => void
  fetchSuggestions: (query: string) => Promise<SuggestionItem[]>
  className?: string
  placeholder?: string
  disabled?: boolean
  label?: string
  autoFocus?: boolean
  onEnter?: () => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([])
  const load = useRef(fetchSuggestions)
  useEffect(() => { load.current = fetchSuggestions })

  useEffect(() => {
    if (!isOpen || disabled) return
    let stale = false
    // Suggestions are a help, not a need: if they fail, typing still works.
    const timer = setTimeout(() => { load.current(value).then(data => { if (!stale) setSuggestions(data) }).catch(() => { if (!stale) setSuggestions([]) }) }, value ? 300 : 0)
    return () => { stale = true; clearTimeout(timer) }
  }, [value, isOpen, disabled])

  return (
    <Combo value={value} onChange={onChange} disabled={disabled} label={label ?? placeholder ?? 'Suggestion'} placeholder={placeholder} inputClassName={className} autoFocus={autoFocus} onEnter={onEnter}
      onOpen={() => setIsOpen(true)} onPick={option => onChange(option.label)}
      options={suggestions.filter(item => item.text !== value).map(item => ({ key: item.text, label: item.text, end: `used ${item.count}×` }))} />
  )
}
