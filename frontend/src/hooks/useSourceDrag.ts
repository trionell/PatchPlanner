import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { followDrag } from '../lib/pointerDrag'
import { moveToLine, type SourceMove } from '../lib/sourceOrder'

export interface SourceDrag {
  id: number
  /** Where the drop line sits, in the panel's own unzoomed px; null where a drop does nothing. */
  line: number | null
}

/** How far above or below the rows still counts as the first or the last place. */
const REACH = 24

/**
 * Dragging a source to another place in the Sources panel.
 *
 * The rows stay still and a line shows the place, as on the sheets. Rows are found by
 * `data-source` inside the container.
 */
export function useSourceDrag(onMove?: (move: SourceMove) => void) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<SourceDrag | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopRef.current?.(), [])

  const start = (id: number, event: ReactPointerEvent) => {
    const container = containerRef.current
    if (!container || !onMove || drag || event.button !== 0) return
    let move: SourceMove | null = null
    stopRef.current = followDrag(event, container, {
      look: (x, y) => {
        const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-source]'))
        const box = container.getBoundingClientRect()
        const inside = x >= box.left && x <= box.right && y >= box.top - REACH && y <= box.bottom + REACH
        const below = rows.findIndex((row) => {
          const rect = row.getBoundingClientRect()
          return y < rect.top + rect.height / 2
        })
        const line = below < 0 ? rows.length : below
        // The order is read from the rows the line is drawn between: the list can be
        // refetched while a source is held, and a captured one would name another neighbour.
        const order = rows.map((row) => ({ id: Number(row.dataset.source) }))
        move = inside ? moveToLine(order, id, line) : null
        const last = rows[rows.length - 1]
        setDrag({ id, line: move ? (rows[line]?.offsetTop ?? last.offsetTop + last.offsetHeight) : null })
      },
      finish: (drop) => {
        setDrag(null)
        if (drop && move) onMove(move)
      },
    })
  }

  return { containerRef, drag, start }
}
