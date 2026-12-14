import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { followDrag } from '../lib/pointerDrag'
import { dropNote, dropNumber, landingLine, laneGaps, planMove, type CascadePlan, type Lane, type LaneGap } from '../lib/cascade'

export interface DropTarget {
  to: number
  plan: CascadePlan
}

/** What a held row draws. Positions are measured in the pointer handler, never in render. */
export interface RowDrag {
  id: number
  lane: Lane
  target: DropTarget | null
  line: { y: number; labelX: number; note: string } | null
  gaps: { n: number; text: string; y: number; target: boolean }[]
}

/** How near the line between two rows counts as aiming at the free numbers there. */
const GAP_REACH = 7

/**
 * Dragging a sheet row to another number (Slice 50, patterns.md §2).
 *
 * The rows stay still while one is held and only their numbers change, so the preview is
 * read in place. It also stays up until `onDrop` settles: the save and the read back take a
 * moment, and letting go early would flash the old numbers.
 *
 * Rows are found by `data-row` inside the container, and the drop line's label sits over the
 * cell marked `data-drop-label`.
 */
export function useRowDrag({ laneOf, onDrop }: { laneOf: (id: number) => Lane | undefined; onDrop: (id: number, target: DropTarget) => Promise<unknown> | void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<RowDrag | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopRef.current?.(), [])

  const start = (id: number, event: ReactPointerEvent) => {
    const container = containerRef.current
    const lane = laneOf(id)
    const me = lane?.rows.find((row) => row.id === id)
    if (!container || !lane || !me || drag || event.button !== 0) return

    const gaps = laneGaps(lane, me)
    let current: RowDrag | null = null

    const rowElement = (rowId: number) => container.querySelector<HTMLElement>(`tr[data-row="${rowId}"]`)
    const edge = (at: { row: number; side: 'top' | 'bottom' }) => rowElement(at.row)?.getBoundingClientRect()[at.side] ?? 0

    const aimedGap = (y: number): LaneGap | undefined => {
      const lastRow = lane.rows[lane.rows.length - 1].id
      return gaps.find((gap) => {
        const line = edge(gap)
        // Below the last row there is nothing else to aim at, so the reach is longer.
        return Math.abs(y - line) <= GAP_REACH || (gap.row === lastRow && gap.side === 'bottom' && y > line && y < line + 24)
      })
    }

    const look = (x: number, y: number) => {
      const frameBox = container.getBoundingClientRect()
      const base = frameBox.top
      const inside = x >= frameBox.left && x <= frameBox.right
      const gap = inside ? aimedGap(y) : undefined
      const over = inside && lane.rows.find((row) => {
        const box = rowElement(row.id)?.getBoundingClientRect()
        return box && y >= box.top && y < box.bottom
      })
      const to = gap ? gap.n : over ? dropNumber(lane, me, over) : null
      const plan = to == null ? null : planMove(lane, me, to)
      const target = to != null && plan ? { to, plan } : null
      const at = target && (gap ?? landingLine(lane, me, target.to, target.plan))
      current = {
        id,
        lane,
        target,
        line: at && target ? { y: edge(at) - base, labelX: rowElement(id)?.querySelector<HTMLElement>('[data-drop-label]')?.offsetLeft ?? 0, note: dropNote(lane, me, target.to, target.plan) } : null,
        gaps: gaps.map((item) => ({ n: item.n, text: item.text, y: edge(item) - base, target: item === gap })),
      }
      setDrag(current)
    }

    const finish = async (drop: boolean) => {
      if (drop && current?.target) {
        try {
          await onDrop(id, current.target)
        } catch {
          // The sheet shows its own save error; the preview only has to go.
        }
      }
      setDrag(null)
    }
    stopRef.current = followDrag(event, container, { look, finish: (drop) => void finish(drop) })
  }

  return { containerRef, drag, start }
}
