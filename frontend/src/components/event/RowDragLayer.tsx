import type { RowDrag } from '../../hooks/useRowDrag'
import { DropLine, GapMarker } from '../ui/SheetTable'

/** The drop line and the free-number markers, over the rows of the sheet being dragged in. */
export function RowDragLayer({ drag, name, label }: { drag: RowDrag | null; name: string; label: string }) {
  if (!drag) return null
  return (
    <>
      {drag.gaps.map((gap) => (
        <GapMarker key={gap.n} y={gap.y} target={gap.target}>
          {gap.text}
        </GapMarker>
      ))}
      {drag.line && (
        <DropLine y={drag.line.y} labelX={drag.line.labelX}>
          {name} <span className="font-mono text-amber-300">→ {label}</span>
          <span className="text-zinc-400">{drag.line.note}</span>
        </DropLine>
      )}
    </>
  )
}
