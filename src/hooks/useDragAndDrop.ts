import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as Press, RefObject } from 'react'

/** How long a finger rests on something before it comes loose. A quick swipe still scrolls. */
const HOLD = 350
/** So close to the edge of the list it starts to scroll. */
const EDGE = 40

/**
 * Pick something up and put it down in another cell (an element with `data-cell`).
 * With the mouse at once, with a finger after a short hold. Escape puts it back.
 * Dragging is never the only way: the same change must also be possible with a button.
 */
export function useDragAndDrop<T>(scroller: RefObject<HTMLElement | null>, onDrop: (item: T, cell: string) => void) {
  const [drag, setDrag] = useState<{ item: T; over: string | null } | null>(null)
  /** Give this to the label that follows the pointer. */
  const label = useRef<HTMLDivElement>(null)
  const isLoose = useRef(false)
  const letGo = useRef<(() => void) | null>(null)
  const drop = useRef(onDrop)
  useEffect(() => { drop.current = onDrop })

  useEffect(() => {
    const list = scroller.current
    // Safari only listens to this when it was there before the finger came down.
    const hold = (event: TouchEvent) => { if (isLoose.current && event.cancelable) event.preventDefault() }
    list?.addEventListener('touchmove', hold, { passive: false })
    return () => { list?.removeEventListener('touchmove', hold); letGo.current?.() }
  }, [scroller])

  const pickUp = (item: T) => (press: Press<HTMLElement>) => {
    if (press.button !== 0 || !press.isPrimary || letGo.current || (press.target as Element).closest('[data-no-drag]')) return
    const { pointerId, clientX, clientY } = press
    const isFinger = press.pointerType !== 'mouse'
    let x = clientX, y = clientY, over: string | null = null, frame = 0
    const listeners = new AbortController()
    const { signal } = listeners

    const end = () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      listeners.abort()
      letGo.current = null
      isLoose.current = false
      document.documentElement.classList.remove('is-dragging')
      setDrag(null)
    }
    const look = () => {
      if (label.current) {
        const isRight = x > window.innerWidth - 300
        label.current.style.transform = `translate(${x + (isRight ? -12 : 12)}px, ${y + (isFinger ? -20 : 14)}px) translate(${isRight ? '-100%' : '0'}, ${isFinger ? '-100%' : '0'})`
      }
      const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]')?.dataset.cell ?? null
      if (cell !== over) { over = cell; setDrag({ item, over }) }
    }
    const follow = () => {
      const list = scroller.current
      if (list) {
        const box = list.getBoundingClientRect(), head = list.querySelector('thead')?.offsetHeight ?? 0
        const pull = (at: number, from: number, to: number) => at < from + EDGE ? -Math.min(12, (from + EDGE - at) / 3) : at > to - EDGE ? Math.min(12, (at - to + EDGE) / 3) : 0
        list.scrollBy(pull(x, box.left, box.right), pull(y, box.top + head, box.bottom))
      }
      look()
      frame = requestAnimationFrame(follow)
    }
    const lift = () => {
      clearTimeout(timer)
      isLoose.current = true
      if (isFinger) navigator.vibrate?.(15)
      document.documentElement.classList.add('is-dragging')
      setDrag({ item, over })
      frame = requestAnimationFrame(follow)
      // Letting go also counts as a click for the browser. That one must not open anything, not even after Escape.
      const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation() }
      window.addEventListener('click', swallow, true)
      const release = () => {
        for (const name of ['pointerup', 'pointercancel']) window.removeEventListener(name, release)
        setTimeout(() => window.removeEventListener('click', swallow, true))
      }
      for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, release)
    }
    const timer = isFinger ? setTimeout(lift, HOLD) : undefined

    window.addEventListener('pointermove', event => {
      if (event.pointerId !== pointerId) return
      x = event.clientX; y = event.clientY
      if (isLoose.current) return
      const distance = Math.hypot(x - clientX, y - clientY)
      if (isFinger ? distance > 10 : distance > 5) (isFinger ? end : lift)()
    }, { signal })
    window.addEventListener('pointerup', event => {
      if (event.pointerId !== pointerId) return
      x = event.clientX; y = event.clientY
      if (isLoose.current) look()
      const cell = isLoose.current ? over : null
      end()
      if (cell) drop.current(item, cell)
    }, { signal })
    window.addEventListener('pointercancel', event => { if (event.pointerId === pointerId) end() }, { signal })
    window.addEventListener('blur', end, { signal })
    window.addEventListener('keydown', event => { if (event.key === 'Escape' && isLoose.current) { event.stopPropagation(); end() } }, { signal, capture: true })
    // Holding a finger down would otherwise open the menu of the browser.
    window.addEventListener('contextmenu', event => { if (isFinger) event.preventDefault() }, { signal })
    letGo.current = end
  }

  return { drag, label, pickUp }
}
