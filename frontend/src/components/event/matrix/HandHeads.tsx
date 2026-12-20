import { memo, type CSSProperties } from 'react'
import { headOf, type Patch } from '../../../lib/matrix'
import type { Axis, AxisGroup } from '../../../lib/matrixAxis'
import type { Line, MatrixTable } from '../../../lib/matrixModel'
import { rowMark } from '../../../lib/matrixSquares'
import { cn } from '../../../lib/utils'
import { JackRing } from './MatrixHeads'

const across = (pos: number): CSSProperties => ({ left: `calc(${pos} * var(--s))` })
const down = (pos: number): CSSProperties => ({ top: `calc(${pos} * var(--s))` })
const span = (group: AxisGroup) => `calc(${group.end - group.start} * var(--s))`

interface HeadProps {
  patch: Patch
  axis: Axis
  lit?: string
  /** Lines too small for names: the heads show boxes and some of the numbers. */
  small: boolean
  /** Every how many numbers is written then. */
  step: number
  /** The line size, only to tell whether a box's name fits; whole pixels, so a pinch redraws seldom. */
  cell: number
}

const numberAt = (line: Line, small: boolean, step: number) => (!small ? line.num : Number(line.num) % step === 0 || (line.num === '1' && step > 2) ? line.num : '')
/** Folded, or every jack in it hidden: one line either way. */
const isShut = (group: AxisGroup) => group.folded || group.hidden === group.total
const fits = (group: AxisGroup, cell: number) => (group.end - group.start) * cell >= group.box.name.length * 6.2 + 20
const Fold = ({ folded }: { folded: boolean }) => <i className="text-xs not-italic leading-none text-zinc-300">{folded ? '▸' : '▾'}</i>
const NUM = 'font-mono font-normal tabular-nums'

/* The box heads are buttons for a keyboard and a screen reader. A finger is measured by
   the grid instead, because its target is wider than the name it sees. */

export const HandColumnHeads = memo(function HandColumnHeads({ patch, axis, lit, small, step, cell }: HeadProps) {
  return (
    <div className="relative flex-none" style={{ width: `calc(${axis.size} * var(--s))` }}>
      {axis.groups.map((group) =>
        group.small ? null : (
          <button
            key={group.box.key}
            type="button"
            data-box={group.box.key}
            data-dir="in"
            aria-expanded={!group.folded}
            aria-label={group.box.name}
            className={cn('absolute top-0 overflow-clip whitespace-nowrap border-l border-zinc-700 bg-zinc-900 text-left text-[11px] font-medium leading-5 text-zinc-300', isShut(group) || group.named ? 'h-full' : 'h-5 px-1')}
            style={{ ...across(group.start), width: group.named ? 'var(--s)' : span(group) }}
          >
            {isShut(group) || group.named ? (
              small ? null : (
                <span className="flex h-full w-full items-center gap-1 pb-1 pt-1 [writing-mode:vertical-rl] rotate-180">
                  <Fold folded={!group.named} />
                  {group.box.name}
                </span>
              )
            ) : (
              <span className="sticky inline-flex items-center gap-1" style={{ left: 'calc(var(--rh) + 4px)' }}>
                <Fold folded={false} />
                {(!small || fits(group, cell)) && group.box.name}
              </span>
            )}
          </button>
        ),
      )}
      {axis.items.map((item) => {
        const { line } = item
        if (!line) return null
        const head = headOf(patch, line)
        const on = lit === line.id
        if (small) {
          return (
            <span key={line.id} className={cn('absolute bottom-0 flex w-[var(--s)] items-center justify-center overflow-visible', item.group.small || item.group.named ? 'top-0' : 'top-5', on && 'bg-zinc-800')} style={across(item.pos)}>
              <b className={cn(NUM, 'text-[10px]', on ? 'text-zinc-100' : 'text-zinc-500')}>{numberAt(line, small, step)}</b>
            </span>
          )
        }
        return (
          <span
            key={line.id}
            data-col={line.id}
            className={cn(
              'absolute bottom-0 flex w-[var(--s)] items-center gap-[5px] overflow-hidden whitespace-nowrap border-r pb-[3px] pt-[5px] text-[11px] leading-none [writing-mode:vertical-rl] rotate-180',
              item.group.small || item.group.named ? 'top-0' : 'top-5',
              item.first ? 'border-zinc-700' : 'border-zinc-800/60',
              on ? 'bg-zinc-800 text-zinc-100' : head.derived ? 'text-zinc-500' : 'text-zinc-300',
            )}
            style={across(item.pos)}
          >
            {line.num && <b className={cn(NUM, 'text-[11px]', on ? 'text-zinc-100' : 'text-zinc-500')}>{line.num}</b>}
            {line.shape === 'jack' && <JackRing />}
            <span>{head.text}</span>
          </span>
        )
      })}
    </div>
  )
})

export const HandRowHeads = memo(function HandRowHeads({ patch, table, axis, lit, small, step, cell }: HeadProps & { table: MatrixTable }) {
  return (
    <div className="sticky left-0 z-[3] w-[var(--rh)] flex-none border-r border-zinc-700 bg-zinc-950" style={{ height: `calc(${axis.size} * var(--s))` }}>
      {axis.groups.map((group) =>
        group.small ? null : (
          <button
            key={group.box.key}
            type="button"
            data-box={group.box.key}
            data-dir="out"
            aria-expanded={!group.folded}
            aria-label={group.box.name}
            className={cn('absolute left-0 border-t border-zinc-700 bg-zinc-900 font-medium text-zinc-300', small ? 'flex w-5 flex-col items-center overflow-clip text-[11px]' : 'flex h-[var(--s)] w-full items-center gap-1 px-1.5 text-left text-[11px]')}
            style={small ? { ...down(group.start), height: span(group) } : down(group.start)}
          >
            <Fold folded={group.folded} />
            {small ? fits(group, cell) && <span className="whitespace-nowrap leading-5 [writing-mode:vertical-rl] rotate-180">{group.box.name}</span> : <span className="min-w-0 truncate leading-[1.3]">{group.box.name}</span>}
          </button>
        ),
      )}
      {axis.items.map((item) => {
        const { line } = item
        if (!line) return null
        const head = headOf(patch, line)
        const mark = rowMark(patch, table, line)
        const on = lit === line.id
        return (
          <div
            key={line.id}
            data-row={line.id}
            className={cn(
              'absolute flex h-[var(--s)] items-center whitespace-nowrap text-[11px] leading-none',
              small ? 'left-5 w-6' : 'left-0 w-full gap-[5px] border-t pr-1',
              !small && (item.first && item.group.small ? 'border-zinc-700' : 'border-zinc-800/60'),
              on ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-300',
            )}
            style={down(item.pos)}
          >
            <s className={cn('w-[3px] flex-none self-stretch', small && 'absolute left-0 h-full')} style={{ background: mark.tape }} />
            {line.num && <b className={cn(NUM, 'flex-none text-right', small ? 'w-[19px] text-[10px]' : 'w-3.5 text-[11px]', on ? 'text-zinc-100' : 'text-zinc-500')}>{numberAt(line, small, step)}</b>}
            {!small && (
              <>
                {line.shape === 'jack' && <JackRing />}
                <span className={cn('min-w-0 flex-1 truncate leading-[1.3]', head.derived && !on && 'text-zinc-500')}>{head.text}</span>
                {mark.halfLanded && <span className="flex-none font-mono text-[10px] text-amber-300">no R</span>}
                {mark.feeds && <span className="flex-none font-mono text-[10px] text-zinc-400">×{mark.feeds}</span>}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
})
