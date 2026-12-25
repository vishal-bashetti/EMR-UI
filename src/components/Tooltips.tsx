import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

interface Tip { text: string; x: number; y: number; above: boolean }

/**
 * Says what a button with only an icon does, as soon as the pointer or the keyboard is on it.
 * Give the button `data-tip="Print"`. The browser's own `title` comes late and never for the keyboard.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let on: HTMLElement | null = null
    const hide = () => { clearTimeout(timer); setTip(null) }
    const show = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null
      // Moving about inside one button is not a new visit.
      if (event.type === 'pointerover' && target === on) return
      on = target
      hide()
      if (!target?.dataset.tip) return
      if (event.type === 'focusin' ? !target.matches(':focus-visible') : (event as PointerEvent).pointerType !== 'mouse') return
      timer = setTimeout(() => {
        if (!target.isConnected) return
        const box = target.getBoundingClientRect(), above = box.top > 48
        setTip({ text: target.dataset.tip!, above, x: Math.min(Math.max(box.left + box.width / 2, 60), window.innerWidth - 60), y: above ? box.top - 6 : box.bottom + 6 })
      }, event.type === 'focusin' ? 0 : 200)
    }
    const quiet = { passive: true, capture: true }
    for (const name of ['pointerover', 'focusin']) document.addEventListener(name, show, quiet)
    for (const name of ['pointerdown', 'keydown', 'scroll', 'focusout']) document.addEventListener(name, hide, quiet)
    return () => {
      clearTimeout(timer)
      for (const name of ['pointerover', 'focusin']) document.removeEventListener(name, show, quiet)
      for (const name of ['pointerdown', 'keydown', 'scroll', 'focusout']) document.removeEventListener(name, hide, quiet)
    }
  }, [])

  // The button already has a name for screen readers, so this is for the eyes only.
  return tip && createPortal(<div aria-hidden="true" className="tooltip print:hidden" style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.above ? '-100%' : '0'})` }}>{tip.text}</div>, document.body)
}
