import type { CSSProperties } from 'react'
import { feedNames, inTable, isBillable, isMoved, oneColor, pointColor, refusal, type Patch, type Plan, type Point } from './matrix'
import type { Axis } from './matrixAxis'
import type { Line, MatrixTable } from './matrixModel'
import type { Session } from './matrixSession'

/**
 * What lies in the grid. Every length is a count of lines times `--s`, the size of
 * one line, which the desk sets once and a pinch sets sixty times a second.
 */
export const place = (x: number, y: number): CSSProperties => ({ left: `calc(${x} * var(--s))`, top: `calc(${y} * var(--s))` })

/** What the grid draws, in line counts, so the desk and the phone draw the same. */
export interface Square {
  key: string
  x: number
  y: number
  /**
   * `patched` as stored; `selected` in a block not moved yet; `left` where a held
   * one was; `landing` where it or a new one goes; `blocked` where it cannot;
   * `inWay` what a save removes.
   */
  state: 'patched' | 'selected' | 'left' | 'landing' | 'blocked' | 'inWay'
  /** Undefined reaches nothing, and is drawn hollow. */
  color?: string
  /** One connector carrying both sides. */
  stereo: boolean
  side?: 'L' | 'R'
}

export function squaresOf(patch: Patch, table: MatrixTable, cols: Axis, rows: Axis, session: Session, plan: Plan | null): { squares: Square[]; folded: { x: number; y: number; count: number }[] } {
  const moving = plan !== null && isMoved(session.move)
  const held = new Set(session.block?.groups)
  const leaving = new Set(moving ? [...plan.moved, ...plan.extra].map((point) => point.id) : [])
  const inWay = new Set(session.ask ? session.ask.effects.gone : moving && !plan.bad ? plan.way : [])
  const squares: Square[] = []
  const behind = new Map<string, { x: number; y: number; count: number }>()
  const whole = (point: Point) => point.shape === 'stereo' && !point.role
  for (const point of patch.points) {
    if (!inTable(patch, table, point)) continue
    const x = cols.at.get(point.to)
    const y = rows.at.get(point.from)
    if (x === undefined || y === undefined) {
      const fx = x ?? cols.foldedAt.get(patch.model.lines.get(point.to)?.box ?? '')
      const fy = y ?? rows.foldedAt.get(patch.model.lines.get(point.from)?.box ?? '')
      if (fx === undefined || fy === undefined) continue
      const at = behind.get(`${fx},${fy}`) ?? { x: fx, y: fy, count: 0 }
      behind.set(`${fx},${fy}`, { ...at, count: at.count + 1 })
      continue
    }
    const state = inWay.has(point.group) ? 'inWay' : leaving.has(point.id) ? 'left' : held.has(point.group) ? 'selected' : 'patched'
    squares.push({ key: point.id, x, y, state, color: pointColor(patch, point), stereo: whole(point), side: point.role })
  }
  const land = (from: string, to: string, square: Omit<Square, 'x' | 'y'>) => {
    const x = cols.at.get(to)
    const y = rows.at.get(from)
    if (x !== undefined && y !== undefined) squares.push({ ...square, x, y })
  }
  if (moving) {
    for (const point of [...plan.moved, ...plan.extra]) {
      const was = patch.points.find((other) => other.id === point.id) as Point
      if ('off' in point || !inTable(patch, table, point)) continue
      land(point.from, point.to, { key: `to-${point.id}`, state: plan.badIds.has(point.id) ? 'blocked' : 'landing', color: pointColor(patch, was), stereo: whole(point), side: point.role })
    }
  }
  const fresh = [...(session.ask?.legs ?? []), ...(session.half ? [{ ...session.half, role: 'L' as const, shape: 'y' as const }] : [])]
  fresh.forEach((leg, i) => land(leg.from, leg.to, { key: `new-${i}`, state: 'landing', color: oneColor(['#f59e0b']), stereo: leg.shape === 'stereo' && !leg.role, side: leg.role }))
  return { squares, folded: [...behind.values()] }
}

/** The squares no cable can ever fill. */
export function closedSquares(patch: Patch, cols: Axis, rows: Axis): { x: number; y: number }[] {
  const closed: { x: number; y: number }[] = []
  for (const col of cols.items) {
    if (!col.line) continue
    for (const row of rows.items) if (row.line && refusal(patch, row.line, col.line)) closed.push({ x: col.pos, y: row.pos })
  }
  return closed
}

export interface RowMark {
  /** The colour of what the jack feeds here: shared, or neutral. */
  tape?: string
  /** How many cables or routes leave it, when more than one. */
  feeds?: number
  halfLanded: boolean
}

/** What a sending head says besides its name. */
export function rowMark(patch: Patch, table: MatrixTable, line: Line): RowMark {
  const points = patch.points.filter((point) => point.from === line.id && inTable(patch, table, point))
  const groups = new Set(points.map((point) => point.group))
  return {
    tape: oneColor(points.flatMap((point) => pointColor(patch, point) ?? [])),
    feeds: groups.size > 1 ? points.length : undefined,
    halfLanded: line.role !== 'L' && isHalfLanded(patch, line),
  }
}

function isHalfLanded(patch: Patch, line: Line): boolean {
  const ends = new Set([line.id, ...(line.role === 'R' ? [line.id.replace(/1$/, '0')] : [])])
  return line.shape !== 'mono' && patch.points.some((point) => point.shape === 'y' && ends.has(point.from) && patch.units.get(point.group)?.length === 1)
}

/** What the status line says about a square that is pointed at. */
export function readSquare(patch: Patch, from: string, to: string) {
  const f = patch.model.lines.get(from)
  const t = patch.model.lines.get(to)
  if (!f || !t) return undefined
  const point = patch.points.find((other) => other.from === from && other.to === to)
  const other = patch.points.find((candidate) => candidate.to === to)
  return {
    from: f,
    to: t,
    closed: refusal(patch, f, t),
    point,
    takenBy: !point && other && !t.gathers ? patch.model.lines.get(other.from)?.name : undefined,
    alsoFeeds: feedNames(patch, from).filter((name) => name !== t.name),
    halfLanded: point?.shape === 'y' && patch.units.get(point.group)?.length === 1,
  }
}

/** What a square is, in words: shared by the desk's line and the phone's bar. */
export function squareText(patch: Patch, table: MatrixTable, from: string, to: string, itemLabel: (id: number) => string): string {
  const read = readSquare(patch, from, to)
  if (!read) return ''
  if (read.closed) return read.closed
  if (read.point) {
    if (read.point.item !== undefined) return itemLabel(read.point.item)
    if (isBillable(patch, read.point)) return 'No cable picked'
    if (patch.model.graph === 'routing') return 'Routed'
    return table.noun === 'route' ? 'The desk’s routing, no cable' : 'A built-in run, no cable'
  }
  return read.takenBy ? `Taken by ${read.takenBy}` : 'Free'
}
