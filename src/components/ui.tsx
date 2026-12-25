/* Shared building blocks. Rules and examples: docs/design-system.md */
import { cloneElement, useEffect, useId, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icons } from './Icons'
import { cn } from '../utils/cn'
import { useChosenInSight } from '../hooks/useChosenInSight'
import type { AllergyRecord } from '../api/clinicalHistory'

/* ─── Page parts ─── */

export function PageHead({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="min-w-0">
        <h1>{title}</h1>
        {/* Pass ' ' while the line is not known yet: it keeps its place, so the title does not move. */}
        {sub && <p className="mt-0.5 min-h-[1lh] text-mute">{sub}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  )
}

export function Sheet({ title, sub, actions, children, className, label }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; label?: string }) {
  return (
    <section className={cn('sheet', className)} aria-label={label}>
      {(title || actions) && (
        <header className="sheet-head">
          <div className="min-w-0">
            {title && <h2>{title}</h2>}
            {sub && <p className="text-sm text-mute">{sub}</p>}
          </div>
          {actions && <div className="sheet-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** count: null means "not known yet" and keeps the place free. Never show 0 while loading. */
export interface TabItem<K extends string> { key: K; label: ReactNode; count?: number | null; icon?: ReactNode }

/** Filters a list (kind="filter") or switches the view below it (kind="view"). */
export function Tabs<K extends string>({ items, value, onChange, label, kind = 'filter', className }: {
  items: TabItem<K>[]; value: K; onChange: (key: K) => void; label: string; kind?: 'filter' | 'view'; className?: string
}) {
  const row = useChosenInSight<HTMLDivElement>(value)
  return (
    <div ref={row} className={cn('tabs', className)} role="group" aria-label={label}>
      {items.map(item => (
        <button key={item.key} type="button" className="tab" onClick={() => onChange(item.key)}
          {...(kind === 'filter' ? { 'aria-pressed': value === item.key } : { 'aria-current': value === item.key ? 'page' as const : undefined })}>
          {item.icon}{item.label}{item.count === null ? <b aria-hidden="true" className="opacity-0">0</b> : item.count !== undefined && <b>{item.count}</b>}
        </button>
      ))}
    </div>
  )
}

export function Segment<K extends string>({ items, value, onChange, label }: { items: { key: K; label: ReactNode }[]; value: K; onChange: (key: K) => void; label: string }) {
  return (
    <div className="segment" role="group" aria-label={label}>
      {items.map(item => <button key={item.key} type="button" aria-pressed={value === item.key} onClick={() => onChange(item.key)}>{item.label}</button>)}
    </div>
  )
}

export function SearchBox({ value, onChange, label, placeholder, className }: { value: string; onChange: (value: string) => void; label: string; placeholder?: string; className?: string }) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <span className="pointer-events-none absolute inset-y-0 left-0 grid w-9 place-items-center text-faint">{Icons.search}</span>
      <input type="search" aria-label={label} placeholder={placeholder ?? label} value={value} onChange={event => onChange(event.target.value)} className="input input-search" />
    </div>
  )
}

/* ─── Nothing here, loading, failed: always say which one it is ─── */

export function Empty({ title, sub, action, className }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('px-5 py-10 text-center', className)}>
      <p className="font-semibold">{title}</p>
      {sub && <p className="mx-auto mt-1 max-w-md text-mute">{sub}</p>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  )
}

/** Long lists are drawn in steps: a page with thousands of rows still opens at once. */
export function ShowMore({ shown, total, step, onMore }: { shown: number; total: number; step: number; onMore: () => void }) {
  if (shown >= total) return null
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 max-md:px-4">
      <button type="button" className="btn" onClick={onMore}>Show {Math.min(step, total - shown)} more</button>
      <span className="text-mute">{shown} of {total} shown</span>
    </div>
  )
}

/** Never let failed data look like "nothing to report". */
export function LoadError({ what, onRetry, className }: { what: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('notice notice-warn mx-5 mb-5', className)}>
      {Icons.alert}
      <p className="flex-1">Could not load {what}.{onRetry && <> <button type="button" className="link" onClick={onRetry}>Try again</button></>}</p>
    </div>
  )
}

const WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-2/5', 'w-3/5']

/**
 * Stands where the content will be, in about its size, so nothing moves when it arrives.
 * lines: text. table: rows of a .data-table. list: names with a line below. split: a list and what is open beside it.
 */
export function Loading({ rows = 4, label = 'Loading…', shape = 'lines', className }: { rows?: number; label?: string; shape?: 'lines' | 'table' | 'list' | 'split'; className?: string }) {
  const each = (draw: (row: number) => ReactNode, count = rows) => Array.from({ length: count }, (_, row) => draw(row))
  const listRow = (row: number) => (
    <div key={row} className="grid h-[65px] content-center gap-2.5 border-t border-line px-5 first:border-t-0 max-md:px-4"><span className={cn('skeleton h-3.5', WIDTHS[row % 5])} /><span className="skeleton h-3 w-2/5" /></div>
  )
  return (
    <div role="status" className={cn(shape === 'lines' && 'px-5 py-4', className)}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        {shape === 'lines' && <div className="grid gap-4">{each(row => <span key={row} className={cn('skeleton h-3.5', WIDTHS[row % 5])} />)}</div>}
        {shape === 'list' && each(listRow)}
        {shape === 'table' && <>
          <div className="h-[38px] max-md:hidden" />
          {each(row => (
            <div key={row} className="flex h-[62px] items-center gap-8 border-t border-line px-5 max-md:h-[88px] max-md:px-4">
              <span className="grid flex-[1.4] gap-2"><span className={cn('skeleton h-3.5', WIDTHS[row % 5])} /><span className="skeleton h-3 w-2/5" /></span>
              <span className="flex-1 max-md:hidden"><span className="skeleton h-3.5 w-3/5" /></span>
              <span className="flex-1 max-md:hidden"><span className="skeleton h-3.5 w-1/2" /></span>
              <span className="skeleton h-8 w-24 flex-none max-md:h-10" />
            </div>
          ))}
        </>}
        {shape === 'split' && (
          <div className="grid divide-line md:grid-cols-[minmax(250px,330px)_minmax(0,1fr)] md:divide-x">
            <div><span className="skeleton m-3 h-[38px]" />{each(listRow)}</div>
            <div className="p-5 max-md:hidden"><span className="skeleton h-6 w-52" /><span className="skeleton mt-3 h-3.5 w-72" /><div className="mt-9 grid gap-9">{each(row => <span key={row} className={cn('skeleton h-3.5', WIDTHS[row % 5])} />, 4)}</div></div>
          </div>
        )}
      </div>
    </div>
  )
}

/** A whole page while its code, or what the person may see, is on the way. */
export function PageLoading({ label = 'Loading page…', shape = 'table' }: { label?: string; shape?: 'lines' | 'table' | 'list' | 'split' }) {
  return (
    <div className="page">
      <div className="page-head"><span className="skeleton my-[5px] h-5 w-44" /></div>
      <Sheet><Loading rows={7} label={label} shape={shape} /></Sheet>
    </div>
  )
}

export function Notice({ tone = 'plain', title, children, className, role }: { tone?: 'plain' | 'warn' | 'alert'; title?: ReactNode; children?: ReactNode; className?: string; role?: string }) {
  return (
    <div role={role} className={cn('notice', tone === 'warn' && 'notice-warn', tone === 'alert' && 'notice-alert', className)}>
      {tone === 'plain' ? Icons.info : Icons.alert}
      <div className="min-w-0 flex-1">{title && <strong className="block font-semibold">{title}</strong>}{children}</div>
    </div>
  )
}

/* ─── Forms ─── */

/** Ties the label, hint and error to the one control inside it. */
export function Field({ label, required, hint, error, children, className }: { label: ReactNode; required?: boolean; hint?: ReactNode; error?: ReactNode; children: ReactElement<Record<string, unknown>>; className?: string }) {
  const auto = useId()
  const id = (children.props.id as string | undefined) ?? auto
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="field-label">{label}{required ? ' *' : ''}</label>
      {cloneElement(children, { id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined, ...(required ? { required: true } : {}) })}
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  )
}

/* ─── Dialogs ─── */

const openDialogs: symbol[] = []
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export interface ModalProps {
  open?: boolean
  onClose: () => void
  title: ReactNode
  sub?: ReactNode
  /** Accessible name of the close button. */
  closeLabel?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** side: a panel from the right, for reading while the page stays in view. */
  placement?: 'center' | 'side'
  footer?: ReactNode
  /** Set when a click outside would lose typing. */
  keepOpen?: boolean
  className?: string
  children?: ReactNode
}

/** Keeps the keyboard inside, closes on Escape, and gives focus back. On a phone it rises from the bottom. */
export function Modal({ open = true, ...props }: ModalProps) {
  return open ? createPortal(<ModalPanel {...props} />, document.body) : null
}

function ModalPanel({ onClose, title, sub, closeLabel = 'Close', size = 'md', placement = 'center', footer, keepOpen, className, children }: Omit<ModalProps, 'open'>) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  useEffect(() => {
    const me = Symbol('dialog')
    const before = document.activeElement as HTMLElement | null
    const node = panel.current
    openDialogs.push(me)
    if (node && !node.contains(document.activeElement)) (node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus()
    const onKey = (event: KeyboardEvent) => {
      if (openDialogs.at(-1) !== me) return
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close.current() }
      if (event.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(item => item.getClientRects().length)
      if (!items.length) { event.preventDefault(); return }
      const edge = event.shiftKey ? items[0] : items.at(-1)
      if (document.activeElement === edge || document.activeElement === node || !node.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      openDialogs.splice(openDialogs.indexOf(me), 1)
      before?.focus?.()
    }
  }, [])

  const width = { sm: 440, md: 560, lg: 760, xl: 1040 }[size]
  return (
    <div className={cn('overlay print:hidden', placement === 'side' && 'overlay-side')} onMouseDown={event => { if (event.target === event.currentTarget && !keepOpen) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cn('dialog', className)} style={{ maxWidth: placement === 'side' ? Math.min(width, 560) : width }}>
        <header className="dialog-head">
          <div className="min-w-0 flex-1">
            <h2 id={titleId}>{title}</h2>
            {sub && <div className="mt-0.5 text-mute">{sub}</div>}
          </div>
          <button type="button" className="x-btn" aria-label={closeLabel} onClick={onClose}>{Icons.x}</button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>
  )
}

/* ─── Clinical signs: the same everywhere ─── */

/** Where a visit has got to. Words and shape, so it never depends on colour. */
export function VisitStatus({ status }: { status: string }) {
  if (['Ongoing', 'In Progress'].includes(status)) return <span className="status status-now">{Icons.dot}With doctor</span>
  if (['Waiting', 'Wait', 'Checked In', 'Open'].includes(status)) return <span className="status">{Icons.ring}Waiting</span>
  if (['Completed', 'Paid', 'Fulfilled', 'Signed', 'Done'].includes(status)) return <span className="status status-ok">{Icons.check}{status === 'Completed' ? 'Done' : status}</span>
  if (status === 'Cancelled' || status === 'No Show') return <span className="status text-mute">{Icons.minus}{status === 'No Show' ? 'Did not come' : status}</span>
  return <span className="status">{status === 'Scheduled' ? 'Expected' : status}</span>
}

const SLOTS = ['morning', 'afternoon', 'evening', 'night'] as const
type DoseParts = Partial<Record<typeof SLOTS[number], string | null>>

/** 1-0-1-0: morning, afternoon, evening, night. */
export function Dose(parts: DoseParts) {
  const values = SLOTS.map(slot => parts[slot]?.trim() || '0')
  const spoken = values.map((value, index) => `${value} ${SLOTS[index]}`).join(', ')
  return <span className="dose" role="img" aria-label={spoken} title={spoken}>{values.map((value, index) => <span key={SLOTS[index]} className={value !== '0' ? 'on' : undefined}>{value}</span>)}</span>
}

/** Red only for a recorded allergy. An empty list means "not checked", never "none". */
export function AllergyTag({ records, isPending, isError, detail }: { records?: AllergyRecord[]; isPending?: boolean; isError?: boolean; detail?: boolean }) {
  if (isPending) return <span className="allergy allergy-wait">Checking allergies…</span>
  if (isError) return <span className="allergy allergy-unknown">{Icons.alert}Could not load allergies</span>
  const active = records?.filter(record => record.status === 'Active') ?? []
  if (!active.length) return <span className="allergy allergy-unknown">{Icons.alert}Allergies not checked yet</span>
  const describe = (record: AllergyRecord) => {
    const more = [record.severity?.toLowerCase(), record.reaction?.toLowerCase()].filter(Boolean).join(', ')
    return detail && active.length === 1 && more ? `${record.allergen}: ${more}` : record.allergen
  }
  return <span className="allergy">{Icons.alert}<span>Allergic to {active.map(describe).join(', ')}</span></span>
}

/** Arrow and word for a result outside its normal range. */
export function RangeFlag({ status }: { status?: 'high' | 'low' | null }) {
  if (!status) return null
  return <span className="flag">{status === 'high' ? Icons.up : Icons.down}{status === 'high' ? 'High' : 'Low'}</span>
}
