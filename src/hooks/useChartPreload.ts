import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getPatient } from '../api/patients'
import { getVisitHistory } from '../api/visits'
import { getAllergies } from '../api/clinicalHistory'
import { getInvoices } from '../api/billing'
import { can } from '../utils/workflow'
import type { User } from '../types'

/** How many visits the chart asks for first. */
export const FIRST_VISITS = 20

/** Starts loading a chart while the pointer rests on a link to it, so it is mostly there after the click. */
export function useChartPreload(me?: User) {
  const client = useQueryClient()
  useEffect(() => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
    if (!can(me, 'view_patients') || connection?.saveData) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = (id: number) => {
      // The same keys as the hooks the chart uses. Quiet: nobody asked for this, so a failure is not announced. The chart asks again.
      void client.prefetchQuery({ queryKey: ['patients', id], queryFn: () => getPatient(id, { quiet: true }) })
      if (can(me, 'view_clinical')) {
        void client.prefetchQuery({ queryKey: ['clinicalHistory', id, 'allergies'], queryFn: () => getAllergies(id, { quiet: true }) })
        void client.prefetchQuery({ queryKey: ['visitHistory', id, FIRST_VISITS], queryFn: () => getVisitHistory(id, FIRST_VISITS, { quiet: true }) })
      } else if (can(me, 'view_billing')) {
        void client.prefetchQuery({ queryKey: ['invoices', id, undefined, undefined], queryFn: () => getInvoices(id, undefined, undefined, { quiet: true }) })
      }
    }
    const start = (event: Event) => {
      clearTimeout(timer)
      const link = event.target instanceof Element ? event.target.closest('a[href^="/patients/"]') : null
      const id = Number(link?.getAttribute('href')?.match(/^\/patients\/(\d+)/)?.[1])
      // Moving across a list must not load every chart in it. A press means it.
      if (id) timer = setTimeout(load, event.type === 'pointerover' ? 150 : 0, id)
    }
    document.addEventListener('pointerover', start, { passive: true })
    document.addEventListener('pointerdown', start, { passive: true })
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerover', start)
      document.removeEventListener('pointerdown', start)
    }
  }, [client, me])
}
