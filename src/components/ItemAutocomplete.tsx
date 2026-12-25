import { useEffect, useState } from 'react'
import { useLabCatalog } from '../hooks/useLabResults'
import { useAppointmentTypes } from '../hooks/useAppointments'
import { useMe } from '../hooks/useUsers'
import { can } from '../utils/workflow'
import { fmtMoney } from '../utils/format'
import { Combo } from './Combo'

/** Type a service, or pick one with its price from the lab list and the appointment types. */
export function ItemAutocomplete({ value, onChange, onSelect, className, placeholder, label = 'Service', autoFocus }: {
  value: string
  onChange: (val: string) => void
  onSelect: (name: string, price: number) => void
  className?: string
  placeholder?: string
  /** Accessible name, when there is more than one line. */
  label?: string
  autoFocus?: boolean
}) {
  const [debouncedValue, setDebouncedValue] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), 300)
    return () => clearTimeout(timer)
  }, [value])

  // The server keeps the lab list from people who do not see clinical records. They still get the appointment types.
  const { data: me } = useMe()
  const labs = useLabCatalog(debouncedValue, { enabled: can(me, 'view_clinical') })
  const types = useAppointmentTypes(debouncedValue)

  const wanted = value ? value.toLowerCase() : ''
  const seen = new Set<string>()
  const services = [
    ...(labs.data ?? []).filter(lab => !wanted || lab.name.toLowerCase().includes(wanted)).map(lab => ({ name: lab.name, price: lab.price, source: 'Lab test' })),
    ...(types.data ?? []).map(type => ({ name: type.name, price: type.rate, source: 'Appointment type' })),
  ].filter(({ name }) => {
    const key = name.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 8)

  return (
    <Combo value={value} onChange={onChange} label={label} placeholder={placeholder} inputClassName={className} autoFocus={autoFocus}
      options={services.map(service => ({ key: service.name, label: service.name, sub: service.source, end: fmtMoney(service.price) }))}
      onPick={option => {
        const picked = services.find(service => service.name === option.key)
        if (picked) onSelect(picked.name, picked.price)
      }}
      message={labs.isError || types.isError ? 'Could not load the price list. Type the service and its price.' : undefined} />
  )
}
