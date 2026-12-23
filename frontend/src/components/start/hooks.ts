import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from 'react'

/** The drawn width of an element, so a drawing can lay itself out for the room it has. */
export function useWidth<T extends Element>(initial: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(initial)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** Whether a section is on screen, and whether it has been properly seen yet. */
export function useOnScreen<T extends Element>(): [RefObject<T | null>, { onScreen: boolean; seen: boolean }] {
  const ref = useRef<T>(null)
  const [state, setState] = useState({ onScreen: true, seen: false })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        const { isIntersecting, intersectionRatio } = entries[entries.length - 1]
        setState((was) => ({ onScreen: isIntersecting, seen: was.seen || intersectionRatio >= 0.3 }))
      },
      { threshold: [0, 0.3] },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, state]
}
