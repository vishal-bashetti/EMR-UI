import { useLayoutEffect, useRef, useState } from 'react'
import { fmtDate } from '../utils/format'
import { parseRange } from '../utils/clinical'

export interface TrendPoint { date: string; value: number; label?: string }

/** One measurement over time against its normal range. Point at it, or use the arrow keys, to read a value. */
export function TrendChart({ name, points, range, unit, height = 118 }: { name: string; points: TrendPoint[]; range?: string | null; unit?: string | null; height?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const measure = () => setWidth(node.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const sorted = [...points].sort((a, b) => +new Date(a.date) - +new Date(b.date))
  const limits = parseRange(range)
  const text = (point: TrendPoint) => point.label ?? String(point.value)
  const spoken = `${name}: ${sorted.map(point => `${text(point)} on ${fmtDate(point.date)}`).join(', ')}.${range ? ` Normal is ${range}.` : ''}`

  if (!sorted.length) return null

  const top = 10, bottom = 20, left = 9, right = 10
  const values = sorted.map(point => point.value)
  const bounds = [...values, ...(limits ? [limits.low, limits.high].filter((value): value is number => value !== null) : [])]
  const low = Math.min(...bounds), high = Math.max(...bounds)
  const pad = (high - low || Math.abs(high) || 1) * 0.12
  const y = (value: number) => top + ((high + pad - value) / (high - low + 2 * pad)) * (height - top - bottom)
  const start = +new Date(sorted[0].date), end = +new Date(sorted.at(-1)!.date)
  const x = (point: TrendPoint, index: number) => end === start
    ? (sorted.length === 1 ? width / 2 : left + index / (sorted.length - 1) * (width - left - right))
    : left + (+new Date(point.date) - start) / (end - start) * (width - left - right)
  const spots = sorted.map((point, index) => [x(point, index), y(point.value)] as const)
  const last = spots.at(-1)!
  const lastOut = !!limits && ((limits.high !== null && values.at(-1)! > limits.high) || (limits.low !== null && values.at(-1)! < limits.low))
  const bandTop = limits ? (limits.high === null ? top - 6 : y(limits.high)) : 0
  const bandBottom = limits ? (limits.low === null ? height - bottom : y(limits.low)) : 0
  const nearest = (clientX: number) => {
    const at = clientX - (box.current?.getBoundingClientRect().left ?? 0)
    return spots.reduce((best, spot, index) => Math.abs(spot[0] - at) < Math.abs(spots[best][0] - at) ? index : best, 0)
  }

  return (
    <div ref={box} className="relative" style={{ height }} role="img" aria-label={spoken} tabIndex={0}
      onPointerMove={event => setActive(nearest(event.clientX))} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        setActive(now => Math.max(0, Math.min(sorted.length - 1, (now ?? sorted.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))))
      }}>
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
          {limits && <>
            <rect x="0" width={width} y={bandTop} height={Math.max(0, bandBottom - bandTop)} fill="var(--band)" />
            <text x="6" y={bandBottom - 5} fontSize="12" fill="var(--mute)">Normal {range}</text>
          </>}
          {active !== null && <line x1={spots[active][0]} x2={spots[active][0]} y1={top - 6} y2={height - bottom} stroke="var(--line-strong)" />}
          <polyline points={spots.map(spot => spot.join()).join(' ')} fill="none" stroke="var(--plot)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {spots.slice(0, -1).map((spot, index) => <circle key={index} cx={spot[0]} cy={spot[1]} r={active === index ? 5 : 3} fill="var(--plot)" stroke="var(--sheet)" strokeWidth="1.5" />)}
          <circle cx={last[0]} cy={last[1]} r="5" fill={lastOut ? 'var(--warn-mark)' : 'var(--plot)'} stroke="var(--sheet)" strokeWidth="2" />
          <text x="2" y={height - 4} fontSize="12" fill="var(--mute)">{fmtDate(sorted[0].date)}</text>
          {sorted.length > 1 && <text x={width - 2} y={height - 4} fontSize="12" fill="var(--mute)" textAnchor="end">{fmtDate(sorted.at(-1)!.date)}</text>}
        </svg>
      )}
      {active !== null && width > 0 && (
        <span className="pointer-events-none absolute z-10 rounded-[5px] bg-ink px-2 py-1 text-sm whitespace-nowrap text-sheet" style={{ left: Math.min(Math.max(spots[active][0], 58), width - 58), top: spots[active][1] - 10, transform: 'translate(-50%, -100%)' }}>
          <b className="mr-1.5 font-bold">{text(sorted[active])}{unit ? ` ${unit}` : ''}</b>{fmtDate(sorted[active].date)}
        </span>
      )}
    </div>
  )
}
