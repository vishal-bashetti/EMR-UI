import type { ReactNode } from 'react'

const draw = (paths: ReactNode, strokeWidth = 1.8) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
)

const calendar = <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /></>
const people = <><circle cx="9" cy="8" r="4" /><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 4a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-4-5.6" /></>
const note = <path d="M6 2h9l5 5v15H6zM14 2v6h6M10 13h6M10 17h6" />
const bars = <path d="M4 21V10M10 21V4M16 21v-8M21 21H3" />

/** One icon set: 18px, one line weight. Icons are decoration; the button or link carries the name. */
export const Icons = {
  today: draw(<><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4M8 14l2.5 2.5L16 12" /></>),
  calendar: draw(calendar),
  appointments: draw(calendar),
  patients: draw(people),
  users: draw(people),
  visits: draw(note),
  note: draw(note),
  flask: draw(<path d="M9 2h6M10 2v7L4.5 18.5A2 2 0 0 0 6.2 22h11.6a2 2 0 0 0 1.7-3.5L14 9V2M7.5 15h9" />),
  pill: draw(<path d="m10.5 20.5 10-10a5 5 0 0 0-7-7l-10 10a5 5 0 0 0 7 7zM8.5 8.5l7 7" />),
  messages: draw(<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z" />),
  billing: draw(<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2zM9 7h6M9 11h6M9 15h3" />),
  reports: draw(bars),
  activity: draw(bars),
  settings: draw(<><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19" /></>),
  dashboard: draw(<><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>),
  logout: draw(<path d="M9 21H4V3h5M16 17l5-5-5-5M21 12H9" />),
  search: draw(<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.5-4.5" /></>),
  plus: draw(<path d="M12 5v14M5 12h14" />, 2),
  minus: draw(<path d="M6 12h12" />, 2),
  x: draw(<path d="M18 6 6 18M6 6l12 12" />),
  check: draw(<path d="m5 12 5 5L20 7" />, 2.2),
  up: draw(<path d="M12 19V5M6 11l6-6 6 6" />, 2.4),
  down: draw(<path d="M12 5v14M6 13l6 6 6-6" />, 2.4),
  chevronLeft: draw(<path d="m15 5-7 7 7 7" />, 2),
  chevronRight: draw(<path d="m9 5 7 7-7 7" />, 2),
  chevronDown: draw(<path d="m5 9 7 7 7-7" />, 2),
  arrowLeft: draw(<path d="m15 5-7 7 7 7" />, 2),
  user: draw(<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a7 7 0 0 1 7-6h2a7 7 0 0 1 7 6v1" /></>),
  clock: draw(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
  trash: draw(<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 11v6M14 11v6" />),
  edit: draw(<path d="M4 20h4L20 8l-4-4L4 16zM13.5 6.5l4 4" />),
  eye: draw(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>),
  print: draw(<path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z" />),
  download: draw(<path d="M12 3v12M6 10l6 6 6-6M4 21h16" />),
  upload: draw(<path d="M12 16V4M6 9l6-6 6 6M4 21h16" />),
  refresh: draw(<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" />),
  phone: draw(<path d="M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z" />),
  send: draw(<path d="M21 3 3 10l7 4 4 7zM10 14 21 3" />),
  speaker: draw(<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" />),
  heartbeat: draw(<path d="M2 12h4l3-8 5 16 3-8h5" />),
  stethoscope: draw(<><path d="M5 3H3v6a5 5 0 0 0 10 0V3h-2M8 14v2a5 5 0 0 0 10 0v-2" /><circle cx="18" cy="11" r="2.5" /></>),
  clipboard: draw(<><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 2h6v4H9zM9 12h6M9 16h4" /></>),
  diagnosis: draw(<path d="M12 3v18M3 12h18" />),
  treatment: draw(<><rect x="4" y="7" width="16" height="13" rx="2" /><path d="M9 7V4h6v3M12 11v5M9.5 13.5h5" /></>),
  alert: draw(<path d="M12 3 2 20h20zM12 10v4M12 17v.5" />, 2),
  info: draw(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></>, 2),
  ring: draw(<circle cx="12" cy="12" r="7" />, 2.4),
  dot: <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor" /></svg>,
  more: draw(<path d="M5 12h.01M12 12h.01M19 12h.01" />, 3),
  sun: draw(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19" /></>),
  moon: draw(<path d="M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10z" />),
  language: draw(<path d="M3 6h10M8 3v3M5 6c1 4 4 7 7 8M11 6c-1 4-4 7-7 8M12 21l4.5-10L21 21M13.5 18h6" />),
  sidebar: draw(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>),
} as const satisfies Record<string, ReactNode>
