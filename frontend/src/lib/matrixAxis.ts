import { headOf, type Patch } from './matrix'
import type { Box, Line, LineDir } from './matrixModel'

/**
 * The matrix's geometry, counted in lines and not in pixels: the desk draws a
 * line at 20 px and the phone at whatever the zoom is.
 */

export interface AxisGroup {
  box: Box
  /** No head: too few lines, each of which names the box itself. */
  small: boolean
  folded: boolean
  /** An open column box too narrow for its name: a column of its own holds it, upright. */
  named: boolean
  start: number
  end: number
  /** Every line of the box, and how many of them are not drawn. */
  total: number
  hidden: number
}

export interface AxisItem {
  group: AxisGroup
  pos: number
  /** A row of its own for the box's name, or the one line of a folded column. */
  head?: boolean
  line?: Line
  first?: boolean
  /** Lines are left out just before this one. */
  gap?: boolean
}

export interface Axis {
  items: AxisItem[]
  groups: AxisGroup[]
  size: number
  at: Map<string, number>
  /** Where a folded box's one line is. */
  foldedAt: Map<string, number>
}

export interface AxisView {
  folded: ReadonlySet<string>
  /** Boxes whose hidden jacks are drawn for now. */
  opened: ReadonlySet<string>
  search: string
}

export const matches = (patch: Patch, line: Line, query: string) => `${headOf(patch, line).text} ${line.name} ${line.num}`.toLowerCase().includes(query)

export function patchedCount(patch: Patch, box: Box, dir: LineDir): number {
  const used = new Set(patch.points.map((point) => (dir === 'out' ? point.from : point.to)))
  return (dir === 'out' ? box.out : box.in).filter((line) => used.has(line.id)).length
}

/** The lines of a box Flow hides, less those with a cable on either side. */
export function hiddenLines(patch: Patch, box: Box, dir: LineDir): Line[] {
  const used = new Set(patch.points.flatMap((point) => [point.from, point.to]).map((id) => patch.model.lines.get(id)).flatMap((line) => (line ? line.ports.map((port) => `${line.kind}:${line.ref}:${sideKey(box, line.dir)}:${port}`) : [])))
  return (dir === 'out' ? box.out : box.in).filter((line) => line.hidden && !line.ports.some((port) => used.has(`${line.kind}:${line.ref}:${sideKey(box, dir)}:${port}`)))
}
/* A pass-through's in and out are one jack; a device's hide apart. */
const sideKey = (box: Box, dir: LineDir) => (box.kind === 'device' ? dir : 'both')

export function buildAxis(patch: Patch, boxes: Box[], dir: LineDir, view: AxisView): Axis {
  const query = view.search.trim().toLowerCase()
  const visible = (box: Box) => {
    if (view.opened.has(box.key)) return dir === 'out' ? box.out : box.in
    const hidden = new Set(hiddenLines(patch, box, dir))
    return (dir === 'out' ? box.out : box.in).filter((line) => !hidden.has(line))
  }
  const shown = new Map(boxes.map((box) => [box.key, visible(box)]))
  /* An axis nothing matches on stays whole, or there would be nothing to patch to. */
  const searching = query !== '' && boxes.some((box) => shown.get(box.key)?.some((line) => matches(patch, line, query)))
  const axis: Axis = { items: [], groups: [], size: 0, at: new Map(), foldedAt: new Map() }
  for (const box of boxes) {
    const all = dir === 'out' ? box.out : box.in
    const small = dir === 'out' ? box.smallOut : box.smallIn
    let lines = shown.get(box.key) ?? []
    if (searching) lines = lines.filter((line) => matches(patch, line, query))
    if (lines.length === 0 && (searching || small)) continue
    const folded = view.folded.has(box.key) && query === '' && !small
    /* Counted at the desk's 20 px a line: the name, its caret and some air. A row box always has a line for it. */
    const named = dir === 'in' && !small && !folded && lines.length > 0 && lines.length * 20 < box.name.length * 6.2 + 24
    const group: AxisGroup = { box, small, folded, named, start: axis.size, end: 0, total: all.length, hidden: all.length - lines.length }
    if (!small && (dir === 'out' || folded || named || lines.length === 0)) {
      axis.items.push({ group, pos: axis.size, head: true })
      axis.size += 1
    }
    if (folded) axis.foldedAt.set(box.key, group.start)
    else
      lines.forEach((line, i) => {
        axis.items.push({ group, pos: axis.size, line, first: i === 0, gap: i > 0 && line.index !== lines[i - 1].index + 1 })
        axis.at.set(line.id, axis.size)
        axis.size += 1
      })
    group.end = axis.size
    axis.groups.push(group)
  }
  return axis
}

export const itemAt = (axis: Axis, pos: number): AxisItem | undefined => axis.items[Math.floor(pos)]
export const linesOf = (axis: Axis): Line[] => axis.items.flatMap((item) => (item.line ? [item.line] : []))

/* ---- the phone ---- */

export const ZOOM_STEPS = [16, 22, 32, 44]
/** 100 %: a line wide enough to read its name. */
export const WORKING_SIZE = 32
/** Below this a line has no room for a name, and the heads shrink. */
export const SMALL_LINE = 14
const HEAD = { row: 108, col: 114, small: 44 }

export const isSmall = (cell: number) => cell < SMALL_LINE
export const rowHead = (cell: number) => (isSmall(cell) ? HEAD.small : HEAD.row)
export const colHead = (cell: number) => (isSmall(cell) ? HEAD.small : HEAD.col)
/** Which numbers are written when lines are small: every one, every second, fourth or eighth. */
export const numberStep = (cell: number) => (!isSmall(cell) ? 1 : cell >= 8 ? 2 : cell >= 4 ? 4 : 8)

/** The line size that shows the whole table. */
export function fitCell(width: number, height: number, cols: number, rows: number): number {
  const full = Math.min((width - HEAD.row) / Math.max(cols, 1), (height - HEAD.col) / Math.max(rows, 1))
  const small = Math.min((width - HEAD.small) / Math.max(cols, 1), (height - HEAD.small) / Math.max(rows, 1))
  return Math.max(3, Math.min(44, full >= SMALL_LINE ? full : Math.min(SMALL_LINE - 0.1, small)))
}

/** The next zoom step up or down, the fit being the lowest. */
export function stepCell(cell: number, fit: number, direction: 1 | -1): number | undefined {
  const steps = [...(fit < ZOOM_STEPS[0] - 0.5 ? [fit] : []), ...ZOOM_STEPS]
  return direction > 0 ? steps.find((step) => step > cell + 0.5) : steps.filter((step) => step < cell - 0.5).at(-1)
}

export const clampCell = (cell: number, fit: number) => Math.max(Math.min(fit, ZOOM_STEPS[0]), Math.min(44, cell))

/**
 * Which box a tap on a head means. `at` is the tap's place along the axis in
 * pixels from its start. A box's name is at least 44 px to a finger, reaching
 * into its neighbours by at most half of each; of two in reach the smaller wins,
 * then the nearer.
 */
export function boxAtTap(axis: Axis, dir: LineDir, cell: number, at: number, inBand: boolean): AxisGroup | undefined {
  const small = isSmall(cell)
  let best: { length: number; distance: number; group: AxisGroup } | undefined
  for (const group of axis.groups) {
    if (group.small) continue
    const oneLine = group.folded || group.named || (dir === 'out' && !small)
    /* An open column's name is the low band at the top; under it are the lines' own names. */
    if (dir === 'in' && !small && !group.folded && !group.named && !inBand) continue
    const length = oneLine ? cell : (group.end - group.start) * cell
    const distance = Math.abs(at - group.start * cell - length / 2)
    const reach = Math.max(length, Math.min(44, small ? 44 : 2 * length)) / 2
    if (distance > reach) continue
    if (!best || length < best.length - 0.1 || (Math.abs(length - best.length) < 0.1 && distance < best.distance)) best = { length, distance, group }
  }
  return best?.group
}

/** The scroll that brings a stretch into view, or the same one when it is there already. */
export function scrollTo(scroll: number, view: number, from: number, to: number, pad: number, centred = false): number {
  if (centred) return (from + to) / 2 - view / 2
  let next = scroll
  if (to + pad > next + view) next = to + pad - view
  if (from - pad < next && to - from < view) next = from - pad
  return next
}

/** How far the first line in view moved, in lines: what to scroll by so that it stays where it was. */
export function stillShift(old: Axis, now: Axis, scroll: number): number {
  if (old === now) return 0
  const still = linesOf(old).find((line) => (old.at.get(line.id) as number) >= scroll - 0.05 && now.at.has(line.id))
  return still ? (now.at.get(still.id) as number) - (old.at.get(still.id) as number) : 0
}

/** Where a box's name was when a finger landed on it, in pixels from the axis's first visible one. */
export interface HeldName {
  key: string
  start: number
  /** The finger, if it was one. */
  tap?: number
}

/**
 * The scroll that keeps a box's name where it was after it folded or opened. A
 * folded box is one line; if that would no longer be under the finger, it goes there.
 */
export function nameScroll(now: Axis, dir: LineDir, cell: number, held: HeldName): number | undefined {
  const group = now.groups.find((candidate) => candidate.box.key === held.key)
  if (!group) return undefined
  const length = group.folded || group.named || (dir === 'out' && !isSmall(cell)) ? cell : (group.end - group.start) * cell
  const under = held.tap === undefined || (held.tap >= held.start && held.tap < held.start + length)
  const start = !under && group.folded ? (held.tap as number) - length / 2 : held.start
  return Math.max(0, group.start * cell - start)
}
