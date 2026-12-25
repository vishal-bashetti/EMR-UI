import { Link } from 'react-router-dom'
import type { Appointment } from '../types'
import { worklistStage } from '../utils/workflow'
import { fmtTime, patientName } from '../utils/format'
import { cn } from '../utils/cn'

const HOUR = 3_600_000
const words = { finished: 'done', consulting: 'with the doctor', waiting: 'waiting', scheduled: 'expected' } as const

/** The whole day at a glance: every token on the hour it was booked for. */
export function DayLine({ rows, now }: { rows: Appointment[]; now: Date | null }) {
  if (rows.length < 2) return null
  const times = rows.map(row => +new Date(row.appointment_time))
  const floor = (time: number) => { const date = new Date(time); date.setMinutes(0, 0, 0); return +date }
  const start = floor(Math.min(...times)), end = Math.max(floor(Math.max(...times)) + HOUR, start + 3 * HOUR)
  const at = (time: number) => `${(time - start) / (end - start) * 100}%`
  const hours = Array.from({ length: Math.round((end - start) / HOUR) + 1 }, (_, index) => start + index * HOUR)
  const every = Math.ceil(hours.length / 13)
  // A token goes on the first line where it does not touch the one before it.
  const width = (end - start) * 0.045
  const taken: number[] = []
  const chips = [...rows].sort((a, b) => +new Date(a.appointment_time) - +new Date(b.appointment_time)).map(row => {
    const time = +new Date(row.appointment_time), free = taken.findIndex(until => until <= time)
    const level = free < 0 ? taken.length : free
    taken[level] = time + width
    return { row, time, level }
  })
  const levels = Math.min(taken.length, 4)
  const showNow = now && +now >= start && +now <= end

  return (
    <section aria-label="The day by hour" className="sheet relative mb-4 hidden px-6 pt-4 pb-2.5 md:block">
      <div className="relative mx-3" style={{ height: levels * 28 + 26 }}>
        {hours.map((hour, index) => (
          <div key={hour} aria-hidden="true" className="absolute top-0 bottom-5 border-l border-line" style={{ left: at(hour) }}>
            {index % every === 0 && <span className="absolute top-full mt-1 -translate-x-1/2 text-xs text-mute tabular-nums">{fmtTime(hour)}</span>}
          </div>
        ))}
        {showNow && <div aria-hidden="true" className="absolute -top-2 bottom-5 z-10 border-l-2 border-pen" style={{ left: at(+now) }} />}
        {chips.map(({ row, time, level }) => {
          if (level >= 4) return null
          const stage = worklistStage(row), missed = row.status === 'No Show' || row.status === 'Cancelled'
          const late = stage === 'waiting' && now && time < +now - 5 * 60_000
          const label = `${row.token_number ? `Token ${row.token_number}, ` : ''}${patientName(row.patient)}, ${fmtTime(time)}, ${missed ? 'did not come' : words[stage]}`
          return (
            <Link key={row.id} to={`/patients/${row.patient_id}`} data-tip={label} aria-label={label} style={{ left: at(time), top: level * 28 }}
              className={cn('absolute z-20 ml-1 grid h-6 min-w-6 place-items-center rounded-[5px] border px-1 text-sm font-semibold tabular-nums no-underline hover:border-pen hover:text-pen',
                stage === 'finished' && 'border-transparent bg-well font-normal text-faint', missed && 'line-through',
                stage === 'consulting' && 'border-pen-fill bg-pen-fill text-white hover:text-white',
                stage === 'waiting' && 'border-ink bg-sheet text-ink', late && 'border-warn text-warn',
                stage === 'scheduled' && 'border-line-strong bg-sheet font-normal text-mute')}>
              {row.token_number || '–'}
            </Link>
          )
        })}
      </div>
    </section>
  )
}
