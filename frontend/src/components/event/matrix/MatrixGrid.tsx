import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { Matrix } from '../../../hooks/useMatrix'
import { useStillAxes } from '../../../hooks/useStillAxes'
import { countCables, isMoved, plural, refusal, type Move } from '../../../lib/matrix'
import { buildAxis, itemAt, linesOf, scrollTo, type AxisItem } from '../../../lib/matrixAxis'
import { inTable } from '../../../lib/matrix'
import type { Line } from '../../../lib/matrixModel'
import { SEARCHING, back, boxOver, carryBlock, dropBlock, hold, IDLE_SESSION, patchRun, planOf, pressSquare, stepBlock, unpatchBlock, type BoxHit } from '../../../lib/matrixSession'
import { closedSquares, place, squaresOf } from '../../../lib/matrixSquares'
import { cn } from '../../../lib/utils'
import { COL_HEAD, ColumnHeads, LINE, ROW_HEAD, RowHeads } from './MatrixHeads'
import { MatrixLine } from './MatrixLine'
import { Ground, Mark, Squares } from './MatrixMarks'

interface Spot {
  from: string
  to: string
}

const ARROWS: Record<string, ['from' | 'to', 1 | -1]> = { ArrowUp: ['from', -1], ArrowDown: ['from', 1], ArrowLeft: ['to', -1], ArrowRight: ['to', 1] }
/** How near the edge a drag scrolls the grid, and how fast. */
const EDGE = 28
const SPEED = 8

/**
 * The matrix at a desk (matrix-view §01–09): senders down, receivers across. A click
 * patches, a box selects or patches a run, and a block is dragged or stepped along
 * one axis. Nothing here decides what an act means; lib/matrixSession does.
 */
export function MatrixGrid({ m, search, itemLabel, onPickFor, onColumn, openColumn }: {
  m: Matrix
  search: string
  itemLabel: (id: number) => string
  onPickFor: (groups: string[]) => void
  /** A click on a column's head, where it opens something (Desk Routing's mix). */
  onColumn?: (line: Line) => void
  openColumn?: string
}) {
  const { patch, table, session, folded, opened, shown, readOnly } = m
  const searching = search.trim() !== ''
  const view = useMemo(() => ({ folded, opened, search }), [folded, opened, search])
  const cols = useMemo(() => buildAxis(patch, table.cols, 'in', view), [patch, table, view])
  const rows = useMemo(() => buildAxis(patch, table.rows, 'out', view), [patch, table, view])
  const closed = useMemo(() => closedSquares(patch, cols, rows), [patch, cols, rows])
  const plan = useMemo(() => planOf(patch, session), [patch, session])
  const { squares, folded: behind } = useMemo(() => squaresOf(patch, table, cols, rows, session, plan), [patch, table, cols, rows, session, plan])
  const heldLines = useMemo(() => {
    const groups = new Set(session.block?.groups)
    return new Set(patch.points.filter((point) => groups.has(point.group)).flatMap((point) => [point.from, point.to]))
  }, [patch, session.block])

  const scroller = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useStillAxes(scroller, cols, rows, LINE, `${table.id} ${search}`)

  const [hover, setHover] = useState<(Spot & { keyboard?: boolean }) | null>(null)
  const [box, setBox] = useState<BoxHit | null>(null)
  /** Where Shift and the arrows started a box. */
  const [corner, setCorner] = useState<{ x: number; y: number } | null>(null)
  const dragging = useRef(false)
  const touched = useRef(false)

  const at = (event: { clientX: number; clientY: number }) => {
    const rect = (body.current as HTMLElement).getBoundingClientRect()
    const x = (event.clientX - rect.left) / LINE
    const y = (event.clientY - rect.top) / LINE
    return { x, y, col: itemAt(cols, x), row: itemAt(rows, y) }
  }
  const spotOf = (col?: AxisItem, row?: AxisItem): Spot | null => (col?.line && row?.line ? { from: row.line.id, to: col.line.id } : null)

  const press = (spot: Spot) => m.act((now, current, t) => pressSquare(now, t, current, spot.from, spot.to))
  const focusGrid = () => scroller.current?.focus({ preventScroll: true })

  /* The block's leading edge stays in view. After the render, because the line under
     the grid grows with what it has to say and takes the height from it. */
  const { move, along } = session
  useLayoutEffect(() => {
    const el = scroller.current
    const landed = plan?.moved.filter((point) => !point.off && inTable(patch, table, point))
    if (!el || !landed?.length || !isMoved(move) || dragging.current) return
    const axis = move.end === 'from' ? rows : cols
    const edge = (move.by > 0 ? Math.max : Math.min)(...landed.map((point) => axis.at.get(point[move.end]) ?? 0)) * LINE
    if (move.end === 'from') el.scrollTop = scrollTo(el.scrollTop, el.clientHeight - COL_HEAD, edge, edge + LINE, 0)
    else el.scrollLeft = scrollTo(el.scrollLeft, el.clientWidth - ROW_HEAD, edge, edge + LINE, 0)
    // Only a step moves it, never somebody's scroll or fold after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [move, along])

  const step = (end: 'from' | 'to', by: 1 | -1) => {
    m.setSession(stepBlock(patch, session, end, by, searching))
    focusGrid()
  }

  /** Where a drag from one line to another puts the block. */
  const moveBetween = (end: 'from' | 'to', anchor: Line, target: Line, base: number): Move =>
    target.box === anchor.box ? { end, by: target.index - anchor.index + base } : { end, by: target.index - anchor.index, box: target.box }

  const startDrag = (event: ReactPointerEvent) => {
    touched.current = event.pointerType === 'touch'
    if (event.button !== 0 || readOnly || touched.current) return
    const start = at(event)
    const spot = spotOf(start.col, start.row)
    if (!spot) return
    event.preventDefault()
    focusGrid()
    setCorner(null)
    setBox(null)
    const stored = patch.points.some((point) => session.block?.groups.includes(point.group) && point.from === spot.from && point.to === spot.to)
    const landed = plan?.moved.some((point) => !point.off && point.from === spot.from && point.to === spot.to)
    const onBlock = !!session.block && !session.ask && (stored || landed)
    const base = stored ? 0 : session.move.by
    let last: { clientX: number; clientY: number } = event
    let moved = false
    let end: 'from' | 'to' | null = null
    let carried = session
    let drawn: BoxHit | null = null
    let frame = 0
    dragging.current = true

    const look = () => {
      const now = at(last)
      if (!onBlock) {
        const clamp = (value: number, size: number) => Math.min(Math.max(Math.floor(value), 0), size - 1)
        drawn = boxOver(patch, table, cols, rows, { x: Math.floor(start.x), y: Math.floor(start.y) }, { x: clamp(now.x, cols.size), y: clamp(now.y, rows.size) }, searching)
        setHover(null)
        setBox(drawn)
        return
      }
      const dx = now.x - start.x
      const dy = now.y - start.y
      if (!end && Math.max(Math.abs(dx), Math.abs(dy)) >= 0.6) end = Math.abs(dy) >= Math.abs(dx) ? 'from' : 'to'
      if (!end) return
      if (searching) {
        carried = { ...session, note: SEARCHING }
        m.setSession(carried)
        return
      }
      const axis = end === 'from' ? rows : cols
      const value = end === 'from' ? now.y : now.x
      const lines = linesOf(axis)
      const target = value < 0 ? lines[0] : value >= axis.size ? lines[lines.length - 1] : itemAt(axis, value)?.line
      const anchor = (end === 'from' ? start.row : start.col)?.line
      if (!target || !anchor) return
      carried = carryBlock(patch, session, moveBetween(end, anchor, target, session.move.end === end && !session.move.box ? base : 0))
      m.setSession(carried)
    }
    const tick = () => {
      const el = scroller.current
      if (el && moved) {
        const rect = el.getBoundingClientRect()
        const vx = last.clientX > rect.right - EDGE ? SPEED : last.clientX < rect.left + ROW_HEAD + EDGE ? -SPEED : 0
        const vy = last.clientY > rect.bottom - EDGE ? SPEED : last.clientY < rect.top + COL_HEAD + EDGE ? -SPEED : 0
        const { scrollLeft, scrollTop } = el
        if (vx || vy) el.scrollBy(vx, vy)
        if (el.scrollLeft !== scrollLeft || el.scrollTop !== scrollTop) look()
      }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (next: PointerEvent) => {
      last = next
      if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return
      moved = true
      look()
    }
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', onKey, true)
      cancelAnimationFrame(frame)
      dragging.current = false
      setBox(null)
    }
    const cancel = () => {
      finish()
      if (onBlock) m.setSession({ ...session, move: { end: 'from', by: 0 }, note: '' })
    }
    const onKey = (key: globalThis.KeyboardEvent) => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      cancel()
    }
    const onUp = () => {
      finish()
      if (!moved) {
        if (!onBlock) press(spot)
        return
      }
      if (onBlock) {
        if (isMoved(carried.move)) m.act((now, _, t) => dropBlock(now, t, carried))
        return
      }
      if (drawn?.block) m.setSession(hold(drawn.block))
      else if (session.block) m.setSession(IDLE_SESSION)
      else if (drawn && drawn.run.length > 1) {
        const { run } = drawn
        m.act((now, current, t) => patchRun(now, t, current, run))
      } else if (drawn && searching) m.setSession({ ...IDLE_SESSION, note: drawn.text })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', onKey, true)
    frame = requestAnimationFrame(tick)
    unmount.current = finish
  }
  /* A drag listens on the window, so leaving the view has to end it. */
  const unmount = useRef<() => void>(() => {})
  useEffect(() => () => unmount.current(), [])

  const onClick = (event: { clientX: number; clientY: number }) => {
    const { col, row } = at(event)
    const foldedBox = col?.group.folded ? col.group : row?.group.folded ? row.group : undefined
    if (foldedBox) m.toggleFold(foldedBox.box.key)
    else if (touched.current && !readOnly) {
      /* A finger scrolls this grid, so its tap is the one thing it does here. */
      const spot = spotOf(col, row)
      if (spot) press(spot)
    }
  }

  const point = (spot: (Spot & { keyboard?: boolean }) | null) => {
    if (spot?.from === hover?.from && spot?.to === hover?.to) return
    setHover(spot)
    if (spot && !session.block && !session.ask && !session.half && (session.message || session.note)) m.setSession({ ...session, message: '', note: '' })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return
    const arrow = ARROWS[event.key]
    if (event.key === 'Escape') {
      setBox(null)
      setCorner(null)
      m.setSession(session.block && isMoved(session.move) && !session.ask ? { ...session, move: { end: 'from', by: 0 }, note: '' } : back(session))
      return
    }
    if (arrow && session.block && !event.shiftKey) {
      event.preventDefault()
      step(...arrow)
      return
    }
    if (session.block && !readOnly) {
      if (event.key === 'Enter') {
        event.preventDefault()
        m.act((now, current, t) => dropBlock(now, t, current))
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        m.act((now, current, t) => unpatchBlock(now, t, current))
        return
      }
    }
    if (arrow) {
      event.preventDefault()
      const down = linesOf(rows)
      const across = linesOf(cols)
      if (down.length === 0 || across.length === 0) return
      let r = down.findIndex((line) => line.id === hover?.from)
      let c = across.findIndex((line) => line.id === hover?.to)
      let from = event.shiftKey && !readOnly ? corner : null
      const pos = (row: number, col: number) => ({ x: cols.at.get(across[col].id) as number, y: rows.at.get(down[row].id) as number })
      if (r < 0 || c < 0) r = c = 0
      else {
        if (event.shiftKey && !readOnly) from ??= pos(r, c)
        if (arrow[0] === 'from') r = Math.min(Math.max(r + arrow[1], 0), down.length - 1)
        else c = Math.min(Math.max(c + arrow[1], 0), across.length - 1)
      }
      const to = pos(r, c)
      setCorner(from)
      setBox(from ? boxOver(patch, table, cols, rows, from, to, searching) : null)
      point({ from: down[r].id, to: across[c].id, keyboard: true })
      const el = event.currentTarget as HTMLElement
      el.scrollTop = scrollTo(el.scrollTop, el.clientHeight - COL_HEAD, to.y * LINE, (to.y + 1) * LINE, 0)
      el.scrollLeft = scrollTo(el.scrollLeft, el.clientWidth - ROW_HEAD, to.x * LINE, (to.x + 1) * LINE, 0)
      return
    }
    if ((event.key === ' ' || event.key === 'Enter') && hover && !readOnly) {
      event.preventDefault()
      if (box?.run.length) {
        const { run } = box
        m.act((now, current, t) => patchRun(now, t, current, run))
      } else if (!box?.block) press(hover)
      setBox(null)
      setCorner(null)
    }
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key !== 'Shift' || !corner) return
    if (box?.block) {
      m.setSession(hold(box.block))
      setBox(null)
      setCorner(null)
    }
  }

  const spot = hover && cols.at.has(hover.to) && rows.at.has(hover.from) ? { x: cols.at.get(hover.to) as number, y: rows.at.get(hover.from) as number } : null
  const open = spot && hover && !readOnly && !session.block && !session.ask && !patch.points.some((p) => p.from === hover.from && p.to === hover.to) && !refusal(patch, patch.model.lines.get(hover.from) as Line, patch.model.lines.get(hover.to) as Line)

  return (
    <div className="flex min-h-[320px] grow flex-col [contain:size]">
      {!m.tablesHeld && <MatrixTabs m={m} />}
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={scroller}
          role="application"
          aria-label={`${table.name}. Arrows move, Space patches, Shift and arrows draw a box.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          className="peer relative min-w-0 flex-1 overflow-auto overscroll-contain outline-hidden [color-scheme:dark]"
          style={{ '--s': `${LINE}px` } as CSSProperties}
        >
          <div className="relative" style={{ width: ROW_HEAD + cols.size * LINE }}>
            <div className="sticky top-0 z-[4] flex border-b border-zinc-700 bg-zinc-950">
              <div className="sticky left-0 z-[5] flex flex-none flex-col justify-end border-r border-zinc-700 bg-zinc-950 px-2 pb-[5px] text-[10px] text-zinc-500" style={{ width: ROW_HEAD }}>
                <span>{table.corner.col} →</span>
                <span>{table.corner.row} ↓</span>
              </div>
              <ColumnHeads patch={patch} axis={cols} lit={hover?.to} held={heldLines} shown={shown} searching={searching} onFold={m.toggleFold} onHidden={m.toggleHidden} onLine={onColumn} open={openColumn} />
            </div>
            <div className="flex">
              <RowHeads patch={patch} table={table} axis={rows} lit={hover?.from} held={heldLines} shown={shown} searching={searching} onFold={m.toggleFold} onHidden={m.toggleHidden} />
              <div
                ref={body}
                data-matrix-body
                className="relative flex-none select-none bg-[linear-gradient(90deg,rgba(39,39,42,.6)_1px,transparent_1px),linear-gradient(transparent_19px,rgba(39,39,42,.6)_19px)] bg-[length:20px_20px] [touch-action:pan-x_pan-y]"
                style={{ width: cols.size * LINE, height: rows.size * LINE }}
                onPointerDown={startDrag}
                onPointerMove={(event) => {
                  if (dragging.current || event.pointerType === 'touch') return
                  const { col, row } = at(event)
                  point(spotOf(col, row))
                }}
                onPointerLeave={() => {
                  if (!dragging.current && hover && !hover.keyboard) setHover(null)
                }}
                onClick={onClick}
              >
                <Ground cols={cols} rows={rows} closed={closed} />
                {spot && (
                  <>
                    <i className="pointer-events-none absolute top-0 w-5 bg-white/5" style={{ left: spot.x * LINE, height: spot.y * LINE }} />
                    <i className="pointer-events-none absolute left-0 h-5 bg-white/5" style={{ top: spot.y * LINE, width: spot.x * LINE }} />
                  </>
                )}
                <Squares squares={squares} folded={behind} />
                {spot && (open || hover?.keyboard) && (
                  <div className={cn('pointer-events-none absolute flex h-5 w-5 items-center justify-center', hover?.keyboard && 'shadow-[inset_0_0_0_2px_#f59e0b]')} style={place(spot.x, spot.y)}>
                    {open && <Mark free />}
                  </div>
                )}
                {box && (
                  <>
                    <div className="pointer-events-none absolute border border-dashed border-amber-500 bg-amber-500/15" style={{ ...place(box.x, box.y), width: box.w * LINE, height: box.h * LINE }} />
                    {box.run.map((leg) => (
                      <div key={`${leg.from} ${leg.to}`} className="pointer-events-none absolute flex h-5 w-5 items-center justify-center" style={place(cols.at.get(leg.to) as number, rows.at.get(leg.from) as number)}>
                        <Mark free />
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
        {/* The heads stick over the scroller's own edge, so its focus ring lies on top of them. */}
        <i className="pointer-events-none absolute inset-0 z-[6] hidden border border-amber-500 peer-focus-visible:block" />
      </div>
      <MatrixLine
        m={m}
        plan={plan}
        hover={hover}
        boxText={box?.text}
        itemLabel={itemLabel}
        onStep={step}
        onGoTo={(by) => {
          m.setSession({ ...session, move: { end: session.move.end, by }, note: '' })
          focusGrid()
        }}
        onPickFor={onPickFor}
        onLeave={focusGrid}
      />
    </div>
  )
}

/** The tab's two tables, each with how much is patched in it. */
function MatrixTabs({ m }: { m: Matrix }) {
  return (
    <div role="group" aria-label="Table" className="flex flex-none gap-4 border-b border-zinc-800 px-3">
      {m.tables.map((table) => (
        <button
          key={table.id}
          type="button"
          aria-pressed={table.id === m.table.id}
          onClick={() => m.selectTable(table.id)}
          className={cn('h-[33px] border-b-2 text-xs', table.id === m.table.id ? 'border-amber-500 text-zinc-100' : 'border-transparent text-zinc-400 hover:text-zinc-200')}
        >
          {table.name}
          <span className="ml-1.5 font-mono text-[11px] text-zinc-500">{plural(countCables(m.patch.points.filter((point) => inTable(m.patch, table, point))), table.noun)}</span>
        </button>
      ))}
    </div>
  )
}
