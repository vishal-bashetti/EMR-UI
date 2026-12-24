import { useEffect, useState } from 'react'
import { fmtTime } from '../utils/format'

/** The clinic's working day runs on this: plain time, no seconds ticking in the corner of your eye. */
export default function HeaderClock() {
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setTime(new Date()), 5000)
    return () => window.clearInterval(timer)
  }, [])
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return <time dateTime={time.toISOString()} title={`Local time, ${zone.split('/').pop()?.replace(/_/g, ' ')}`} className="hidden px-1 font-semibold tabular-nums lg:block"><span className="sr-only">Current time </span>{fmtTime(time)}</time>
}
