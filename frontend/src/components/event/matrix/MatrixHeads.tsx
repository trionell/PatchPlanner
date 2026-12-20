import { memo } from 'react'
import { headOf, type Patch } from '../../../lib/matrix'
import { patchedCount, type Axis, type AxisGroup } from '../../../lib/matrixAxis'
import { rowMark } from '../../../lib/matrixSquares'
import type { Line, MatrixTable } from '../../../lib/matrixModel'
import { cn } from '../../../lib/utils'

/** The desk's heads: 200 px beside the rows, 116 px above the columns, a 20 px line each. */
export const ROW_HEAD = 200
export const COL_HEAD = 116
const BAND = 20
export const LINE = 20

const NUM = 'font-mono text-[11px] tabular-nums text-zinc-500'
/** The ring a stereo jack has in Flow. */
export const JackRing = () => <span className="m-0.5 h-[5px] w-[5px] flex-none rounded-full bg-zinc-500 shadow-[0_0_0_1px_#09090b,0_0_0_2px_#71717a]" />

const upright = '[writing-mode:vertical-rl] rotate-180'

interface HeadProps {
  patch: Patch
  axis: Axis
  /** The line the pointer is on, and those of a held block. */
  lit?: string
  held: ReadonlySet<string>
  shown: ReadonlySet<string>
  onFold: (key: string) => void
  onHidden: (key: string) => void
}

const hiddenWord = (group: AxisGroup, shown: ReadonlySet<string>, searching: boolean) =>
  searching ? undefined : shown.has(group.box.key) ? 'hide again' : group.hidden > 0 ? `${group.hidden} hidden` : undefined

/** `onLine` makes each head a button: Desk Routing opens its mix there; `open` is the one opened. */
export const ColumnHeads = memo(function ColumnHeads({ patch, axis, lit, held, shown, searching, onFold, onHidden, onLine, open }: HeadProps & { searching: boolean; onLine?: (line: Line) => void; open?: string }) {
  return (
    <div className="relative flex-none bg-zinc-950" style={{ width: axis.size * LINE, height: COL_HEAD }}>
      {axis.groups.map((group) => {
        const left = group.start * LINE
        const width = (group.end - group.start) * LINE
        const count = `${patchedCount(patch, group.box, 'in')}/${group.total}`
        if (group.small) return null
        if (group.folded || group.named || group.end - group.start === 1 && group.hidden === group.total) {
          const all = !group.folded && !group.named
          return (
            <button
              key={group.box.key}
              type="button"
              aria-expanded={group.named}
              onClick={() => (all ? onHidden(group.box.key) : onFold(group.box.key))}
              className={cn('absolute top-0 flex w-5 items-center gap-[5px] overflow-hidden whitespace-nowrap border-r border-zinc-700 bg-zinc-900 pb-[3px] pt-[5px] text-left text-[11px] leading-5 text-zinc-300 hover:text-zinc-100', upright)}
              style={{ left, height: COL_HEAD }}
            >
              <i className="text-[8px] not-italic text-zinc-500">{group.named ? '▾' : '▸'}</i>
              {group.box.name} <em className="font-mono text-[10px] not-italic tabular-nums text-zinc-500">{all ? `${group.hidden} hidden` : count}</em>
            </button>
          )
        }
        const hidden = hiddenWord(group, shown, searching)
        return (
          <div key={group.box.key} className="absolute top-0 flex h-5 items-center overflow-clip whitespace-nowrap border-l border-zinc-700 bg-zinc-900 text-[11px] font-medium text-zinc-300" style={{ left, width }}>
            {/* The name stays in sight while its columns scroll past. */}
            <span className="sticky flex min-w-0 items-center gap-1.5 px-[5px]" style={{ left: ROW_HEAD }}>
              <button type="button" aria-expanded className="flex items-center gap-[5px] hover:text-zinc-100" onClick={() => onFold(group.box.key)}>
                <i className="text-[8px] not-italic text-zinc-500">▾</i>
                {group.box.name}
                {width >= 140 && <em className="font-mono text-[10px] not-italic tabular-nums text-zinc-500">{count}</em>}
              </button>
              {width >= 140 && hidden && (
                <button type="button" className="font-mono text-[10px] text-zinc-500 underline decoration-dotted hover:text-zinc-300" onClick={() => onHidden(group.box.key)}>{hidden}</button>
              )}
            </span>
          </div>
        )
      })}
      {axis.items.map((item) =>
        item.line ? (
          <ColumnHead key={item.line.id} patch={patch} line={item.line} left={item.pos * LINE} small={item.group.small || item.group.named} first={!!item.first} lit={lit === item.line.id || open === item.line.id} held={held.has(item.line.id)} onLine={onLine} />
        ) : null,
      )}
    </div>
  )
})

const ColumnHead = memo(function ColumnHead({ patch, line, left, small, first, lit, held, onLine }: { patch: Patch; line: Line; left: number; small: boolean; first: boolean; lit: boolean; held: boolean; onLine?: (line: Line) => void }) {
  const head = headOf(patch, line)
  const Head = onLine ? 'button' : 'span'
  return (
    <Head
      data-col={line.id}
      title={head.text}
      {...(onLine ? { type: 'button' as const, onClick: () => onLine(line) } : {})}
      className={cn(
        'absolute flex w-5 items-center gap-[5px] overflow-hidden whitespace-nowrap border-r pb-[3px] pt-[5px] text-[11px] leading-5',
        upright,
        first ? 'border-zinc-700' : 'border-zinc-800/60',
        lit ? 'bg-zinc-800 text-zinc-100' : line.warn ? 'text-red-400' : head.derived ? 'text-zinc-500' : 'text-zinc-300',
        onLine && 'hover:bg-zinc-800/60 hover:text-zinc-100',
      )}
      style={{ left, top: small ? 0 : BAND, height: small ? COL_HEAD : COL_HEAD - BAND }}
    >
      {line.num && <b className={cn(NUM, 'font-normal', held && 'text-amber-300')}>{line.num}</b>}
      {line.shape === 'jack' && <JackRing />}
      <span>{head.text}</span>
      {line.warn && <span className="font-mono text-[10px]">over</span>}
    </Head>
  )
})

export const RowHeads = memo(function RowHeads({ patch, table, axis, lit, held, shown, searching, onFold, onHidden }: HeadProps & { table: MatrixTable; searching: boolean }) {
  return (
    <div className="sticky left-0 z-[3] flex-none border-r border-zinc-700 bg-zinc-950" style={{ width: ROW_HEAD, height: axis.size * LINE }}>
      {axis.items.map((item) => {
        const { group } = item
        if (item.line) {
          return <RowHead key={item.line.id} patch={patch} table={table} line={item.line} top={item.pos * LINE} first={!!item.first && group.small} lit={lit === item.line.id} held={held.has(item.line.id)} />
        }
        const hidden = group.folded ? undefined : hiddenWord(group, shown, searching)
        return (
          <div key={group.box.key} className="absolute left-0 flex h-5 w-full items-center gap-1.5 border-t border-zinc-700 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-300" style={{ top: item.pos * LINE }}>
            <button type="button" aria-expanded={!group.folded} className="flex min-w-0 flex-1 items-center gap-[5px] hover:text-zinc-100" onClick={() => onFold(group.box.key)}>
              <i className="text-[8px] not-italic text-zinc-500">{group.folded ? '▸' : '▾'}</i>
              <span className="truncate">{group.box.name}</span>
            </button>
            {hidden && (
              <button type="button" className="flex-none font-mono text-[10px] font-normal text-zinc-500 underline decoration-dotted hover:text-zinc-300" onClick={() => onHidden(group.box.key)}>{hidden}</button>
            )}
            <em className="flex-none font-mono text-[10px] font-normal not-italic tabular-nums text-zinc-500">{patchedCount(patch, group.box, 'out')}/{group.total}</em>
          </div>
        )
      })}
    </div>
  )
})

const RowHead = memo(function RowHead({ patch, table, line, top, first, lit, held }: { patch: Patch; table: MatrixTable; line: Line; top: number; first: boolean; lit: boolean; held: boolean }) {
  const head = headOf(patch, line)
  const mark = rowMark(patch, table, line)
  return (
    <div
      data-row={line.id}
      title={head.text}
      className={cn(
        'absolute left-0 flex h-5 w-full items-center gap-1.5 whitespace-nowrap border-b border-zinc-800/60 pr-1.5 text-[11px]',
        first && 'border-t border-t-zinc-700',
        lit ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-300',
      )}
      style={{ top }}
    >
      <s className="w-[3px] flex-none self-stretch" style={{ background: mark.tape }} />
      {line.num && <b className={cn(NUM, 'w-[17px] flex-none text-right font-normal', held && 'text-amber-300')}>{line.num}</b>}
      {line.shape === 'jack' && <JackRing />}
      <span className={cn('min-w-0 flex-1 truncate', head.derived && !lit && 'text-zinc-500')}>{head.text}</span>
      {mark.halfLanded && <span className="font-mono text-[10px] text-amber-300">R not landed</span>}
      {mark.feeds && <span className="flex-none font-mono text-[10px] text-zinc-400">×{mark.feeds}</span>}
    </div>
  )
})
