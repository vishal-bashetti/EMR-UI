import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '../utils/cn'

export interface MenuEntry { label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean; danger?: boolean }

export function MenuButton({ label, children, items, className, disabled, align = 'right', up }: {
  /** Accessible name when the button shows only an icon. */
  label?: string; children: ReactNode; items: MenuEntry[]; className?: string; disabled?: boolean; align?: 'left' | 'right'; up?: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLElement>('.menu-item')?.focus()
    const onDown = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return
    const entries = [...box.current!.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)')]
    const at = entries.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); box.current?.querySelector('button')?.focus() }
    else if (event.key === 'ArrowDown') { event.preventDefault(); entries[(at + 1) % entries.length]?.focus() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); entries[(at - 1 + entries.length) % entries.length]?.focus() }
  }
  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown} onBlur={event => { if (event.relatedTarget && !box.current?.contains(event.relatedTarget)) setOpen(false) }}>
      <button type="button" className={cn('btn', className)} aria-label={label} data-tip={open ? undefined : label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{children}</button>
      {open && (
        <div role="menu" className={cn('menu w-60', align === 'right' ? 'right-0' : 'left-0', up ? 'bottom-full mb-1.5' : 'top-full mt-1.5')}>
          {items.map(item => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} className={cn('menu-item disabled:opacity-45', item.danger && 'text-alert')} onClick={() => { setOpen(false); item.onSelect() }}>
              {item.icon}{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
