import { useLayoutEffect, useRef, type RefObject } from 'react'
import { linesOf, type Axis } from '../lib/matrixAxis'

/**
 * Keeps the matrix where it is when lines come or go above what is in view: the
 * first line still drawn stays under the same pixel. A change of `view` starts
 * from the top left instead.
 */
export function useStillAxes(ref: RefObject<HTMLElement | null>, cols: Axis, rows: Axis, size: number, view: string) {
  const was = useRef({ cols, rows, view })
  useLayoutEffect(() => {
    const before = was.current
    was.current = { cols, rows, view }
    const el = ref.current
    if (!el) return
    if (before.view !== view) {
      el.scrollTo(0, 0)
      return
    }
    const shift = (old: Axis, now: Axis, scroll: number) => {
      if (old === now) return 0
      const still = linesOf(old).find((line) => (old.at.get(line.id) as number) * size >= scroll && now.at.has(line.id))
      return still ? ((now.at.get(still.id) as number) - (old.at.get(still.id) as number)) * size : 0
    }
    const dx = shift(before.cols, cols, el.scrollLeft)
    const dy = shift(before.rows, rows, el.scrollTop)
    if (dx || dy) el.scrollBy(dx, dy)
  }, [ref, cols, rows, size, view])
}
