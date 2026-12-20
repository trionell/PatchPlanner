import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, MoreHorizontal, Search, X } from 'lucide-react'
import { useEscapeToClose } from '../../../hooks/useEscapeToClose'
import { useHandView } from '../../../hooks/useHandView'
import type { Matrix } from '../../../hooks/useMatrix'
import { inTable, isMoved, type Point } from '../../../lib/matrix'
import { boxAtTap, buildAxis, colHead, isSmall, itemAt, linesOf, numberStep, rowHead, WORKING_SIZE, type Axis } from '../../../lib/matrixAxis'
import type { Line, LineDir, TableId } from '../../../lib/matrixModel'
import { back, boxOver, hold, IDLE_SESSION, planOf, stepBlock } from '../../../lib/matrixSession'
import { closedSquares, place, squaresOf } from '../../../lib/matrixSquares'
import { cn } from '../../../lib/utils'
import { PanelActionRow, type PanelAction } from '../../ui/MobilePanel'
import { Sheet } from '../../ui/Sheet'
import { HandBar, HandTools, type Aim } from './HandBar'
import { HandColumnHeads, HandRowHeads } from './HandHeads'
import { Ground, Legend, Mark, Squares } from './MatrixMarks'

/** Below this many pixels a line, the grid's own lines would be all there is to see. */
const TINY = 10
const EDGE = 40
const SPEED = 7
const ICON = 'flex h-11 min-w-11 flex-none items-center justify-center rounded-md text-zinc-300'

/**
 * The matrix in a hand (patterns.md §7i): the whole screen, with the heads pinned. One
 * finger scrolls and two zoom, so a tap in the grid only aims; the bar patches.
 */
export function MatrixHand({ m, eventId, title, actions, sideways, itemLabel, onPickFor, onBack }: {
  m: Matrix
  eventId: number
  title: string
  actions: PanelAction[]
  sideways: boolean
  itemLabel: (id: number) => string
  onPickFor: (groups: string[]) => void
  onBack: () => void
}) {
  const { patch, table, session, folded, opened, readOnly } = m
  const [search, setSearch] = useState('')
  const [finding, setFinding] = useState(false)
  const [menu, setMenu] = useState(false)
  const searching = search.trim() !== ''
  const view = useMemo(() => ({ folded, opened, search }), [folded, opened, search])
  const cols = useMemo(() => buildAxis(patch, table.cols, 'in', view), [patch, table, view])
  const rows = useMemo(() => buildAxis(patch, table.rows, 'out', view), [patch, table, view])
  const closed = useMemo(() => closedSquares(patch, cols, rows), [patch, cols, rows])
  const plan = useMemo(() => planOf(patch, session), [patch, session])
  const { squares, folded: behind } = useMemo(() => squaresOf(patch, table, cols, rows, session, plan), [patch, table, cols, rows, session, plan])

  const scrollerRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const { cell, fit, step, seeAll, ensure, holdName } = useHandView({ scrollerRef, cols, rows, storageKey: `patchplanner.matrixView.${eventId}.${patch.model.graph}.${table.id}`, search })
  const small = isSmall(cell)
  const tiny = cell < TINY

  /* An aim stays while its box is folded, and shows again when that opens. */
  const [aim, setAim] = useState<Aim | null>(null)
  const spotOf = (spot: Aim | null) => (spot && cols.at.has(spot.to) && rows.at.has(spot.from) ? { x: cols.at.get(spot.to) as number, y: rows.at.get(spot.from) as number } : null)
  const spot = spotOf(aim)
  const [named, setNamed] = useState<{ key: string; dir: LineDir } | null>(null)
  const [info, setInfo] = useState('')
  const [corners, setCorners] = useState<{ a: Aim | null; b: Aim | null } | null>(null)
  /* What was selected has been saved, so the selection is over. */
  const selecting = corners !== null && !session.message
  const boxFrom = (a: Aim, b: Aim) => {
    const p = spotOf(a)
    const q = spotOf(b)
    return p && q ? boxOver(patch, table, cols, rows, p, q, searching) : null
  }
  const box = selecting && corners.a && corners.b ? boxFrom(corners.a, corners.b) : null
  const moving = selecting && isMoved(session.move)

  const quiet = () => {
    setInfo('')
    setNamed(null)
    if (session.message || (session.note && !session.block && !session.half)) m.setSession(IDLE_SESSION)
  }
  const stopSelecting = () => {
    setCorners(null)
    m.setSession(IDLE_SESSION)
  }
  const aimAt = (next: Aim) => {
    quiet()
    setCorners(null)
    if (session.half && session.note) m.setSession({ ...session, note: '' })
    setAim(next)
  }
  const setBox = (a: Aim, b: Aim) => {
    const hit = boxFrom(a, b)
    setCorners({ a, b })
    m.setSession(hit?.block ? hold(hit.block) : IDLE_SESSION)
  }

  /* After the render, because the bar grows with what it says and takes the height. */
  useLayoutEffect(() => {
    if (aim && cols.at.has(aim.to) && rows.at.has(aim.from)) ensure([cols.at.get(aim.to) as number], [rows.at.get(aim.from) as number])
    // An aim is brought into view when it is made. Later the planner may scroll away from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aim])
  const { ask, move, along } = session
  useLayoutEffect(() => {
    const seen = (axis: Axis, ids: string[]) => ids.flatMap((id) => axis.at.get(id) ?? [])
    if (ask?.legs) ensure(seen(cols, ask.legs.map((leg) => leg.to)), seen(rows, ask.legs.map((leg) => leg.from)))
    else if (plan && isMoved(move)) {
      const landed = plan.moved.filter((point) => !point.off && inTable(patch, table, point)).map((point) => point[move.end])
      const axis = move.end === 'from' ? rows : cols
      const at = seen(axis, landed)
      const edge = at.length ? [(move.by > 0 ? Math.max : Math.min)(...at)] : []
      if (move.end === 'from') ensure([], edge)
      else ensure(edge, [])
    } else if (ask) {
      const gone = patch.points.find((point: Point) => ask.effects.gone.includes(point.group) && cols.at.has(point.to) && rows.at.has(point.from))
      if (gone) ensure(seen(cols, [gone.to]), seen(rows, [gone.from]))
    }
    // Follows a step or a question, never somebody's scroll after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, move, along])

  useEscapeToClose(true, () => {
    if (session.ask) m.setSession(back(session))
    else if (selecting) stopSelecting()
    else if (session.half) m.setSession(IDLE_SESSION)
    else onBack()
  })
  /* The page behind must not scroll under a finger that lands on a bar. */
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [])

  /** The boxes a selection or a held block lies in, with all between its corners. */
  const isHeld = (key: string) => {
    if (!corners?.a || !selecting) return false
    const ends = [corners.a, corners.b].flatMap((corner) => (corner ? [corner.from, corner.to] : []))
    const groups = new Set(session.block?.groups)
    for (const point of patch.points) if (groups.has(point.group) && inTable(patch, table, point)) ends.push(point.from, point.to)
    if (box) {
      for (const item of cols.items) if (item.line && item.pos >= box.x && item.pos < box.x + box.w) ends.push(item.line.id)
      for (const item of rows.items) if (item.line && item.pos >= box.y && item.pos < box.y + box.h) ends.push(item.line.id)
    }
    return ends.some((id) => patch.model.lines.get(id)?.box === key)
  }
  const toggleBox = (key: string, dir: LineDir, tap?: number) => {
    const name = patch.model.boxes.get(key)?.name
    if (session.ask) {
      m.setSession({ ...session, note: 'Answer this first, then fold.' })
      return
    }
    if (isHeld(key)) {
      m.setSession({ ...session, note: moving ? `${name} holds the block you are moving. Move it or cancel, then fold.` : `${name} is part of the selection. Cancel it to fold.` })
      return
    }
    setInfo('')
    setNamed({ key, dir })
    if (session.message || session.note) m.setSession({ ...session, message: '', note: '' })
    if (session.message) setCorners(null)
    if (searching) return
    holdName(key, dir, tap)
    m.toggleFold(key)
  }
  const showHidden = (key: string, dir: LineDir) => {
    holdName(key, dir)
    if (!folded.has(key)) m.toggleHidden(key)
    else {
      m.toggleFold(key)
      if (!m.shown.has(key)) m.toggleHidden(key)
    }
  }

  /** A name goes to the square its line is patched at, and then to the next one. */
  const followLine = (line: Line) => {
    const end = line.dir === 'out' ? 'from' : 'to'
    const mine = patch.points.filter((point) => point[end] === line.id && inTable(patch, table, point))
    const drawn = mine.filter((point) => spotOf(point))
    if (drawn.length > 0) {
      const next = drawn[(drawn.findIndex((point) => point.from === aim?.from && point.to === aim?.to) + 1) % drawn.length]
      aimAt({ from: next.from, to: next.to })
      return
    }
    if (mine.length === 0 && aim && spot) {
      aimAt({ ...aim, [end]: line.id })
      return
    }
    quiet()
    setCorners(null)
    const far = mine.length > 0 ? patch.model.lines.get(end === 'from' ? mine[0].to : mine[0].from) : undefined
    const farBox = far && patch.model.boxes.get(far.box)
    if (!far) setAim(null)
    setInfo(far ? `${line.name} is patched to ${far.name}. ${searching ? 'Clear the search' : `Open ${farBox?.name}`} to see it.` : `${line.name} has nothing patched here.`)
  }

  /** A finger that pinched or dragged a handle is not a tap. */
  const spent = useRef(false)
  const at = (point: { clientX: number; clientY: number }) => {
    const rect = (bodyRef.current as HTMLElement).getBoundingClientRect()
    const x = ((point.clientX - rect.left) / rect.width) * cols.size
    const y = ((point.clientY - rect.top) / rect.height) * rows.size
    return { x, y, col: itemAt(cols, x), row: itemAt(rows, y) }
  }
  const tapSquare = (point: { clientX: number; clientY: number }) => {
    const { col, row } = at(point)
    if (!col?.line || !row?.line || session.ask) return
    const here = { from: row.line.id, to: col.line.id }
    if (!selecting) aimAt(here)
    else if (!moving) setBox(corners.a ?? here, here)
  }
  const onTap = (event: MouseEvent) => {
    if (spent.current) {
      spent.current = false
      return
    }
    const target = event.target as HTMLElement
    if (target.closest('[data-handle]')) return
    const pressed = event.detail === 0 && target.closest<HTMLElement>('[data-box]')
    if (pressed) {
      toggleBox(pressed.dataset.box as string, pressed.dataset.dir as LineDir)
      return
    }
    const el = event.currentTarget as HTMLElement
    const rect = el.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const left = rowHead(cell)
    const top = colHead(cell)
    if (x < left && y < top) return
    if (x < left || y < top) {
      const dir: LineDir = x < left ? 'out' : 'in'
      const axis = dir === 'out' ? rows : cols
      const along = dir === 'out' ? el.scrollTop + y - top : el.scrollLeft + x - left
      const group = boxAtTap(axis, dir, cell, along, y < 44)
      if (group) toggleBox(group.box.key, dir, dir === 'out' ? y : x)
      else {
        const line = itemAt(axis, along / cell)?.line
        if (line && !selecting && !session.ask) followLine(line)
      }
      return
    }
    const { col, row } = at(event)
    if (!col || !row) return
    if (col.group.folded) toggleBox(col.group.box.key, 'in', x)
    else if (row.group.folded) toggleBox(row.group.box.key, 'out', y)
    else tapSquare(event)
  }

  const nudge = (end: 'from' | 'to', by: 1 | -1) => {
    const lines = linesOf(end === 'from' ? rows : cols)
    const next = (corner: Aim): Aim => {
      const i = lines.findIndex((line) => line.id === corner[end])
      return { ...corner, [end]: lines[Math.min(Math.max(i + by, 0), lines.length - 1)].id }
    }
    if (!selecting) {
      if (aim) aimAt(next(aim))
      return
    }
    if (session.block) {
      m.setSession(stepBlock(patch, session, end, by, searching))
      return
    }
    if (!corners.a || !corners.b) return
    const a = next(corners.a)
    const b = next(corners.b)
    if (a[end] === corners.a[end] || b[end] === corners.b[end]) return
    setBox(a, b)
    ensure([cols.at.get(b.to) as number], [rows.at.get(b.from) as number])
  }

  /* ---- the corner handles ---- */
  const stopDrag = useRef<() => void>(() => {})
  useEffect(() => () => stopDrag.current(), [])
  const dragCorner = (event: ReactPointerEvent, which: 'start' | 'end') => {
    if (!box || !corners?.a || !corners.b) return
    event.preventDefault()
    event.stopPropagation()
    const el = scrollerRef.current as HTMLDivElement
    const inside = (axis: Axis, from: number, size: number) => axis.items.filter((item) => item.line && item.pos >= from && item.pos < from + size).map((item) => item.line as Line)
    const down = inside(rows, box.y, box.h)
    const across = inside(cols, box.x, box.w)
    const first = { from: down[0].id, to: across[0].id }
    const last = { from: down[down.length - 1].id, to: across[across.length - 1].id }
    const still = which === 'start' ? last : first
    let held = which === 'start' ? first : last
    const grabbed = at(event)
    const off = { x: grabbed.x - (cols.at.get(held.to) as number) - 0.5, y: grabbed.y - (rows.at.get(held.from) as number) - 0.5 }
    const nearest = (axis: Axis, value: number) => linesOf(axis).reduce((best, line) => (Math.abs((axis.at.get(line.id) as number) + 0.5 - value) < Math.abs((axis.at.get(best.id) as number) + 0.5 - value) ? line : best)).id
    let pointer: { clientX: number; clientY: number } = event
    let moved = false
    let frame = 0
    const look = () => {
      const now = at(pointer)
      const next = { from: nearest(rows, now.y - off.y), to: nearest(cols, now.x - off.x) }
      if (next.from === held.from && next.to === held.to) return
      held = next
      setBox(still, held)
    }
    const tick = () => {
      if (moved) {
        const rect = el.getBoundingClientRect()
        const { clientX: x, clientY: y } = pointer
        const vx = x > rect.right - EDGE ? SPEED : x < rect.left + rowHead(cell) + EDGE ? -SPEED : 0
        const vy = y > rect.bottom - EDGE ? SPEED : y < rect.top + colHead(cell) + EDGE ? -SPEED : 0
        const { scrollLeft, scrollTop } = el
        if (vx || vy) el.scrollBy(vx, vy)
        if (el.scrollLeft !== scrollLeft || el.scrollTop !== scrollTop) look()
      }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      pointer = next
      if (Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) > 3) moved = true
      if (moved) look()
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    const onUp = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      stop()
      if (moved) ensure([cols.at.get(held.to) as number], [rows.at.get(held.from) as number], { pad: 44 })
      /* A tap on a handle is meant for the square under it. */
      else if (next.type === 'pointerup') tapSquare(next)
    }
    stopDrag.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    frame = requestAnimationFrame(tick)
  }

  const menuRows: PanelAction[] = [
    ...(m.canPutBack ? [{ label: 'Put back the last change', onClick: m.putBack }] : []),
    ...(m.fresh.length > 0 ? [{ label: 'Pick cable for the last run', onClick: () => onPickFor(m.fresh) }] : []),
    ...actions,
  ]
  const close = cell >= TINY
  const handle = "absolute z-[2] h-11 w-11 [touch-action:none] after:absolute after:inset-[11px] after:rounded-full after:border-[3px] after:border-zinc-950 after:bg-amber-500 after:shadow-[0_0_0_1px_#f59e0b] after:content-['']"

  return (
    <div
      data-sideways={sideways || undefined}
      className={cn(
        'fixed inset-0 z-40 h-[100dvh] overflow-hidden bg-zinc-950 pt-[env(safe-area-inset-top)] text-[13px] leading-[1.35] text-zinc-200 [color-scheme:dark] print:hidden',
        sideways ? 'grid grid-cols-[minmax(0,1fr)_calc(216px+env(safe-area-inset-right))] grid-rows-[auto_minmax(0,1fr)] pl-[env(safe-area-inset-left)]' : 'flex flex-col',
      )}
    >
      <div className={cn('flex flex-none flex-wrap items-center gap-1 border-zinc-800 px-1 py-0.5', sideways ? 'col-start-2 row-start-1 border-b border-l pr-[env(safe-area-inset-right)]' : 'border-b')}>
        <button type="button" className={ICON} aria-label="Leave the matrix" onClick={onBack}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        {/* 16 px, or iOS zooms the page when it is touched. */}
        <select
          aria-label="Table"
          className={cn('h-11 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-1.5 text-base text-zinc-100', sideways && 'basis-[110px]')}
          value={table.id}
          onChange={(event) => {
            setAim(null)
            setNamed(null)
            setInfo('')
            setCorners(null)
            m.selectTable(event.target.value as TableId)
          }}
        >
          {m.tables.map((option) => (
            <option key={option.id} value={option.id}>{option.name}</option>
          ))}
        </select>
        {!readOnly && (
          <button
            type="button"
            aria-pressed={selecting}
            className={cn(ICON, 'px-2 text-sm', selecting ? 'bg-amber-500 font-medium text-zinc-950' : 'text-amber-400')}
            onClick={() => {
              quiet()
              m.setSession(IDLE_SESSION)
              setCorners(selecting ? null : { a: spot ? aim : null, b: null })
              if (!selecting && aim && spot) setBox(aim, aim)
            }}
          >
            Select
          </button>
        )}
        <button
          type="button"
          className={ICON}
          aria-label={finding ? 'Close search' : 'Find'}
          aria-expanded={finding}
          onClick={() => {
            if (finding && search) {
              stopSelecting()
              setSearch('')
            }
            setFinding(!finding)
          }}
        >
          {finding ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
        </button>
        <button type="button" className={ICON} aria-label="More" onClick={() => setMenu(true)}>
          <MoreHorizontal className="h-5 w-5" />
        </button>
        {finding && (
          <input
            autoFocus
            type="search"
            aria-label="Find"
            placeholder={patch.model.graph === 'input' ? 'Find a channel or a jack…' : patch.model.graph === 'routing' ? 'Find a channel or a mix…' : 'Find an output or a jack…'}
            className="h-11 min-w-0 flex-[1_1_100%] rounded-md border border-zinc-700 bg-zinc-900 px-2 text-base text-zinc-100"
            value={search}
            onChange={(event) => {
              stopSelecting()
              setNamed(null)
              setInfo('')
              setSearch(event.target.value)
            }}
          />
        )}
      </div>

      <div
        ref={scrollerRef}
        data-matrix-scroller
        className={cn('min-h-0 select-none overflow-auto overscroll-none [-webkit-touch-callout:none] [scrollbar-width:none] [touch-action:pan-x_pan-y] [&::-webkit-scrollbar]:hidden', sideways ? 'col-start-1 row-span-2 row-start-1' : 'flex-1')}
        onClick={onTap}
        onPointerDown={(event) => {
          /* A second finger makes it a pinch, and the click that may follow is no tap. */
          spent.current = !event.isPrimary
        }}
      >
        <div className="relative" style={{ width: `calc(var(--rh) + ${cols.size} * var(--s) + var(--tx, 0px))`, height: `calc(var(--hh) + ${rows.size} * var(--s) + var(--ty, 0px))` }}>
          <div className="sticky top-0 z-[4] flex h-[var(--hh)] border-b border-zinc-700 bg-zinc-950">
            <div className="sticky left-0 z-[5] flex w-[var(--rh)] flex-none flex-col justify-end border-r border-zinc-700 bg-zinc-950 px-1.5 pb-1 text-[10px] text-zinc-500">
              {!small && <><span>{table.corner.col} →</span><span>{table.corner.row} ↓</span></>}
            </div>
            <HandColumnHeads patch={patch} axis={cols} lit={selecting ? undefined : aim?.to} small={small} step={numberStep(cell)} cell={small ? Math.round(cell) : WORKING_SIZE} />
          </div>
          <div className="flex">
            <HandRowHeads patch={patch} table={table} axis={rows} lit={selecting ? undefined : aim?.from} small={small} step={numberStep(cell)} cell={small ? Math.round(cell) : WORKING_SIZE} />
            <div
              ref={bodyRef}
              data-matrix-body
              className={cn('relative flex-none', close ? 'bg-[linear-gradient(90deg,rgba(39,39,42,.6)_1px,transparent_1px),linear-gradient(rgba(39,39,42,.6)_1px,transparent_1px)] bg-[length:var(--s)_var(--s)]' : 'shadow-[inset_-1px_-1px_0_#3f3f46]')}
              style={{ width: `calc(${cols.size} * var(--s))`, height: `calc(${rows.size} * var(--s))` }}
            >
              <Ground cols={cols} rows={rows} closed={closed} />
              {spot && !selecting && (
                <>
                  <i className="pointer-events-none absolute top-0 h-full w-[var(--s)] bg-white/[0.08]" style={place(spot.x, 0)} />
                  <i className="pointer-events-none absolute left-0 h-[var(--s)] w-full bg-white/[0.08]" style={place(0, spot.y)} />
                </>
              )}
              <Squares squares={squares} folded={behind} small={small} tiny={tiny} />
              {box && !moving && !session.ask && (
                <>
                  <div className="pointer-events-none absolute border-2 border-amber-500 bg-amber-500/15" style={{ ...place(box.x, box.y), width: `calc(${box.w} * var(--s))`, height: `calc(${box.h} * var(--s))` }} />
                  {box.run.map((leg) => (
                    <div key={`${leg.from} ${leg.to}`} className="pointer-events-none absolute flex h-[var(--s)] w-[var(--s)] items-center justify-center" style={place(cols.at.get(leg.to) as number, rows.at.get(leg.from) as number)}>
                      <Mark free />
                    </div>
                  ))}
                  <div data-handle="start" className={handle} style={{ left: `max(-6px, calc(${box.x} * var(--s) - 34px))`, top: `max(-6px, calc(${box.y} * var(--s) - 34px))` }} onPointerDown={(event) => dragCorner(event, 'start')} />
                  <div data-handle="end" className={handle} style={{ left: `min(calc(100% - 38px), calc(${box.x + box.w} * var(--s) - 10px))`, top: `min(calc(100% - 38px), calc(${box.y + box.h} * var(--s) - 10px))` }} onPointerDown={(event) => dragCorner(event, 'end')} />
                </>
              )}
              {spot && !selecting && (
                <div
                  data-aim
                  className="pointer-events-none absolute h-[var(--s)] w-[var(--s)] after:absolute after:left-1/2 after:top-1/2 after:h-[max(16px,100%)] after:w-[max(16px,100%)] after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-[3px] after:border-2 after:border-amber-500 after:content-['']"
                  style={place(spot.x, spot.y)}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <div
        className={cn(
          'flex-none border-zinc-700 bg-zinc-950/60 px-2 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))]',
          sideways ? 'col-start-2 row-start-2 flex min-h-0 flex-col overflow-auto overscroll-contain border-l pr-[calc(8px+env(safe-area-inset-right))]' : 'border-t',
        )}
      >
        <div role="status" className={cn('flex min-h-12 flex-col gap-0.5', sideways ? 'flex-1 justify-start' : 'justify-center')}>
          <HandBar
            m={m}
            plan={plan}
            aim={spot ? aim : null}
            box={box}
            selecting={selecting}
            named={named}
            info={info}
            cols={cols}
            rows={rows}
            searching={searching}
            itemLabel={itemLabel}
            onStopSelecting={stopSelecting}
            onGoTo={(by) => m.setSession({ ...session, move: { end: session.move.end, by }, note: '' })}
            onPickFor={onPickFor}
            onShowHidden={showHidden}
          />
        </div>
        {!session.ask && (
          <HandTools cell={cell} fit={fit} working={WORKING_SIZE} nudges={selecting ? (box ? 'Move' : undefined) : spot ? 'Aim' : undefined} onZoom={(direction) => step(direction, spot ?? undefined)} onSeeAll={() => seeAll(selecting ? undefined : (spot ?? undefined))} onNudge={nudge} />
        )}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={title} flush>
        {menuRows.map((action) => (
          <PanelActionRow key={action.label} action={action} onDone={() => setMenu(false)} />
        ))}
        <Legend graph={patch.model.graph} className="grid grid-cols-2 gap-2 px-4 py-3.5 text-xs text-zinc-400" />
      </Sheet>
    </div>
  )
}
