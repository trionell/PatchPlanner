import type { PointerEvent as ReactPointerEvent } from 'react'

/** How far the pointer travels before a press on a grip is a drag and not a click. */
const THRESHOLD = 4
const EDGE = 48

/**
 * Follows one press on a grip until it ends: the sheets' rows and the Sources panel's.
 *
 * `look` runs on every move past the threshold, and again as the surface scrolls under a
 * pointer held near its edge. `finish` runs once, and only if the press became a drag;
 * `drop` is false after Esc or a cancelled pointer. Returns a function that abandons it.
 */
export function followDrag(
  event: ReactPointerEvent,
  container: HTMLElement,
  { look, finish }: { look: (x: number, y: number) => void; finish: (drop: boolean) => void },
): () => void {
  event.preventDefault()
  const scroller = scrollParent(container)
  const startY = event.clientY
  let x = event.clientX
  let y = startY
  let frame = 0
  let dragging = false

  const scroll = () => {
    const box = scroller.getBoundingClientRect()
    const top = Math.max(0, box.top)
    const bottom = Math.min(window.innerHeight, box.bottom)
    const by = y < top + EDGE ? -8 : y > bottom - EDGE ? 8 : 0
    if (by !== 0) {
      const before = scroller.scrollTop
      scroller.scrollTop += by
      if (scroller.scrollTop !== before) look(x, y)
    }
    frame = requestAnimationFrame(scroll)
  }

  const listeners = new AbortController()
  const stop = () => {
    listeners.abort()
    cancelAnimationFrame(frame)
  }
  const end = (drop: boolean, released = true) => {
    stop()
    if (!dragging) return
    swallowClick(released)
    finish(drop)
  }
  const options = { signal: listeners.signal }
  window.addEventListener(
    'pointermove',
    (next) => {
      if (next.pointerId !== event.pointerId) return
      x = next.clientX
      y = next.clientY
      if (!dragging) {
        if (Math.abs(y - startY) < THRESHOLD) return
        dragging = true
        frame = requestAnimationFrame(scroll)
      }
      look(x, y)
    },
    options,
  )
  window.addEventListener('pointerup', (next) => next.pointerId === event.pointerId && end(true), options)
  window.addEventListener('pointercancel', (next) => next.pointerId === event.pointerId && end(false), options)
  window.addEventListener(
    'keydown',
    (key) => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      end(false, false)
    },
    { ...options, capture: true },
  )
  return stop
}

/**
 * The click that ends a drag is not a click on the row under it. After Esc the button is
 * still down, so that click is yet to come.
 */
function swallowClick(released: boolean) {
  const eat = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', eat, { capture: true, once: true })
  const done = () => setTimeout(() => window.removeEventListener('click', eat, { capture: true }))
  if (released) done()
  else for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, done, { once: true })
}

function scrollParent(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) return parent
  }
  return document.documentElement
}
