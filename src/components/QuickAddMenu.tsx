import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icons } from './Icons'
import { useMe } from '../hooks/useUsers'
import { can } from '../utils/workflow'

interface QuickAddMenuProps {
  onOpenNewPatient?: () => void
}

export function QuickAddMenu({ onOpenNewPatient }: QuickAddMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const { data: me } = useMe()
  const canCreatePatient = can(me, 'manage_patients') && can(me, 'view_patients')

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setIsOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
      // Ctrl+N shortcut for New Patient
      if (canCreatePatient && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n' && !event.shiftKey) {
        event.preventDefault()
        setIsOpen(false)
        if (onOpenNewPatient) onOpenNewPatient()
        else navigate('/patients?action=new')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [navigate, onOpenNewPatient, canCreatePatient])

  const go = (path: string) => () => { setIsOpen(false); navigate(path) }
  const options = [
    { label: 'New patient', shortcut: 'Ctrl N', icon: Icons.userPlus, permissions: ['manage_patients', 'view_patients'],
      action: () => { setIsOpen(false); if (onOpenNewPatient) onOpenNewPatient(); else navigate('/patients?action=new') } },
    { label: 'Add walk-in', icon: Icons.walkIn, permissions: ['manage_appointments', 'view_appointments', 'view_patients'], action: go('/appointments?action=walkin') },
    { label: 'New appointment', icon: Icons.calendarPlus, permissions: ['manage_appointments', 'view_appointments', 'view_patients'], action: go('/appointments?action=book') },
    { label: 'New prescription', icon: Icons.pill, permissions: ['manage_clinical', 'view_clinical', 'view_patients'], action: go('/visits/new?action=start') },
    { label: 'Lab order', icon: Icons.flask, permissions: ['manage_clinical', 'view_clinical', 'view_patients'], action: go('/labs?action=new') },
  ].filter(option => option.permissions.every(permission => can(me, permission)))

  if (options.length === 0) return null

  return (
    <div className="relative" ref={menuRef}>
      <button type="button" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} aria-label="Quick Add" className="btn">
        {Icons.plus}<span>New</span>
      </button>
      {isOpen && (
        <div className="menu right-0 mt-1.5 w-64">
          {options.map(option => (
            <button key={option.label} type="button" onClick={option.action} className="menu-item">
              {option.icon}<span className="flex-1">{option.label}</span>
              {option.shortcut && <kbd className="hidden font-sans text-xs text-mute md:inline">{option.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
