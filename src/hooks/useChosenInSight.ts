import { useEffect, useRef } from 'react'

/** For a row of tabs that scrolls sideways on a narrow screen: keeps the chosen one in sight. */
export function useChosenInSight<T extends HTMLElement>(chosenKey: string) {
  const row = useRef<T>(null)
  useEffect(() => {
    const box = row.current, chosen = box?.querySelector<HTMLElement>('[aria-current], [aria-pressed="true"]')
    if (!box || !chosen || box.scrollWidth <= box.clientWidth) return
    const offset = chosen.getBoundingClientRect().left - box.getBoundingClientRect().left
    box.scrollLeft += offset - (box.clientWidth - chosen.offsetWidth) / 2
  }, [chosenKey])
  return row
}
