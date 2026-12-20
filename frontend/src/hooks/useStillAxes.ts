import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { stillShift, type Axis } from '../lib/matrixAxis'

/**
 * Keeps the matrix where it is when lines come or go above what is in view: the
 * first line still drawn stays under the same pixel. A change of `view` starts
 * from the top left instead.
 */
export function useStillAxes(ref: RefObject<HTMLElement | null>, cols: Axis, rows: Axis, size: number, view: string) {
  const was = useRef({ cols, rows, view })
  /* Read as it scrolls: once the lines have changed, a shorter table has already been cut to its new end. */
  const scroll = useRef({ x: 0, y: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      scroll.current = { x: el.scrollLeft, y: el.scrollTop }
    }
    el.addEventListener('scroll', read, { passive: true })
    return () => el.removeEventListener('scroll', read)
  }, [ref])
  useLayoutEffect(() => {
    const before = was.current
    was.current = { cols, rows, view }
    const el = ref.current
    if (!el) return
    if (before.view !== view) {
      el.scrollTo(0, 0)
      return
    }
    const { x, y } = scroll.current
    const left = x + stillShift(before.cols, cols, x / size) * size
    const top = y + stillShift(before.rows, rows, y / size) * size
    if (left !== x || top !== y) el.scrollTo(left, top)
  }, [ref, cols, rows, size, view])
}
