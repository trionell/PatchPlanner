import { memo, type CSSProperties } from 'react'
import { cn } from '../../../lib/utils'
import type { Axis } from '../../../lib/matrixAxis'
import type { MatrixGraph } from '../../../lib/matrixModel'
import { place, type Square } from '../../../lib/matrixSquares'

const HATCH = 'bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgba(113,113,122,0.22)_3px_4px)]'
const CROSS =
  'after:absolute after:inset-0.5 after:content-[""] after:bg-[linear-gradient(45deg,transparent_46%,#f87171_46%_54%,transparent_54%),linear-gradient(-45deg,transparent_46%,#f87171_46%_54%,transparent_54%)]'

const STATES: Record<Square['state'], string> = {
  patched: '',
  selected: 'bg-amber-500/15 shadow-[inset_0_0_0_1px_#f59e0b]',
  left: 'opacity-[.28]',
  landing: 'bg-amber-500/15 shadow-[inset_0_0_0_1px_#f59e0b]',
  blocked: 'shadow-[inset_0_0_0_1px_#a1a1aa] bg-[repeating-linear-gradient(135deg,transparent_0_3px,#71717a_3px_4px)]',
  inWay: cn('shadow-[inset_0_0_0_1px_#f87171]', CROSS),
}

/** The mark itself: filled in its colour, hollow when it reaches nothing, ringed when one connector is both sides. */
export function Mark({ color, stereo = false, free = false, tiny = false, className }: { color?: string; stereo?: boolean; free?: boolean; tiny?: boolean; className?: string }) {
  const ring = color ?? '#71717a'
  return (
    <i
      className={cn('block flex-none rounded-[1px]', !color && !free && (tiny ? 'border border-zinc-500' : 'border-2 border-zinc-500'), free && 'border border-zinc-300', className)}
      style={{
        width: 'clamp(4px, calc(var(--s) * 0.5), 16px)',
        height: 'clamp(4px, calc(var(--s) * 0.5), 16px)',
        background: free ? undefined : color,
        boxShadow: stereo && !tiny ? `0 0 0 2px #09090b, 0 0 0 3px ${ring}` : undefined,
      }}
    />
  )
}

export const Squares = memo(function Squares({ squares, folded, small = false, tiny = false }: { squares: Square[]; folded: { x: number; y: number; count: number }[]; small?: boolean; tiny?: boolean }) {
  return (
    <>
      {squares.map((square) => (
        <div
          key={square.key}
          data-state={square.state}
          className={cn(
            'pointer-events-none absolute flex h-[var(--s)] w-[var(--s)] items-center justify-center gap-px font-mono text-[10px] leading-none text-zinc-200',
            !(tiny && (square.state === 'selected' || square.state === 'landing')) && STATES[square.state],
          )}
          style={place(square.x, square.y)}
        >
          {square.state !== 'blocked' && <Mark color={square.color} stereo={square.stereo} tiny={tiny} className={square.state === 'inWay' ? 'opacity-35' : undefined} />}
          {square.side && !small && square.state !== 'blocked' && <span>{square.side}</span>}
        </div>
      ))}
      {folded.map(({ x, y, count }) => (
        <span key={`f${x},${y}`} className="pointer-events-none absolute flex h-[var(--s)] w-[var(--s)] items-center justify-center font-mono text-[10px] tabular-nums text-zinc-300" style={place(x, y)}>
          {count}
        </span>
      ))}
    </>
  )
})

/** The ground under the squares: box edges, gaps where jacks are hidden, and what cannot join. */
export const Ground = memo(function Ground({ cols, rows, closed }: { cols: Axis; rows: Axis; closed: { x: number; y: number }[] }) {
  return (
    <>
      {cols.items.map((item) =>
        item.first || item.head ? (
          <i key={item.pos} className="pointer-events-none absolute h-full w-px bg-zinc-700" style={place(item.pos, 0)} />
        ) : item.gap ? (
          <i key={item.pos} className="pointer-events-none absolute h-full w-px bg-zinc-500" style={place(item.pos, 0)} />
        ) : null,
      )}
      {rows.items.map((item) =>
        item.head ? (
          <i key={item.pos} className="pointer-events-none absolute h-[var(--s)] w-full border-t border-zinc-700 bg-zinc-900" style={place(0, item.pos)} />
        ) : item.gap || (item.first && item.group.small) ? (
          <i key={item.pos} className={cn('pointer-events-none absolute h-px w-full', item.gap ? 'bg-zinc-500' : 'bg-zinc-700')} style={place(0, item.pos)} />
        ) : null,
      )}
      {closed.map(({ x, y }) => (
        <i key={`${x},${y}`} data-closed className={cn('pointer-events-none absolute h-[var(--s)] w-[var(--s)] bg-clip-padding border-l border-t border-transparent', HATCH)} style={place(x, y)} />
      ))}
    </>
  )
})

/** What the marks mean, once, at the end of the line or in the phone's menu. */
export function Legend({ graph, stereo = true, className }: { graph: MatrixGraph; stereo?: boolean; className?: string }) {
  const entry = 'flex items-center gap-1.5'
  if (graph === 'routing') {
    return (
      <div className={className} style={{ '--s': '20px' } as CSSProperties}>
        <span className={entry}><Mark color="#f59e0b" />Patched, in the tape of what it carries</span>
        <span className={entry}><i className={cn('block h-3.5 w-3.5', HATCH)} />Cannot route</span>
      </div>
    )
  }
  return (
    <div className={className} style={{ '--s': '20px' } as CSSProperties}>
      <span className={entry}><Mark color="#f59e0b" />Patched</span>
      <span className={entry}><Mark />{graph === 'input' ? 'Reaches no channel' : 'Carries no output'}</span>
      {stereo && <span className={cn(entry, 'ml-0.5')}><Mark color="#f59e0b" stereo /><span className="ml-0.5">Stereo</span></span>}
      {stereo && <span className={entry}><i className={cn('block h-3.5 w-3.5', HATCH)} />Cannot join</span>}
    </div>
  )
}
