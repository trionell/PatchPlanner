import { joinRefusal } from './cableRules'
import { isCableless, portKey, type Box, type Line, type MatrixModel, type MatrixTable, type PatchCable, type TableId } from './matrixModel'
import { legRole, unfedLine } from './multiLines'

/**
 * What the matrix does to a patch (matrix-view D2, D3). Everything here works on
 * whole patches: an action gives the patch it would leave, the side effects are
 * the difference between the two, and the save is that same difference as a batch.
 */

/**
 * One square: a mono run, one leg of a Y, one side of a stereo cable into a
 * pair, or a whole stereo cable between two stereo jacks.
 */
export interface Point {
  id: string
  /** The cable or route it belongs to. */
  group: string
  from: string
  to: string
  shape: 'mono' | 'stereo' | 'y'
  role?: 'L' | 'R'
  item?: number
  /** The rows behind it; none until it is saved. */
  rows: number[]
}

export type NewPoint = Pick<Point, 'from' | 'to' | 'shape' | 'role'>

export interface Patch {
  model: MatrixModel
  points: Point[]
  units: Map<string, Point[]>
  /** The out port feeding an in port, and the in ports an out port feeds. */
  feeds: Map<string, string>
  fed: Map<string, string[]>
  /**
   * A multi line carrying both sides holds two legs on its one port: R's feed,
   * and the side each leg leaving a multi line carries (stage-multi-stereo-lines).
   */
  feedsR: Map<string, string>
  sides: Map<string, 'L' | 'R'>
}

/** How many cables these squares are. */
export const countCables = (points: Pick<Point, 'group'>[]) => new Set(points.map((point) => point.group)).size

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const lineOf = (patch: Patch, id: string) => patch.model.lines.get(id) as Line
const boxOf = (patch: Patch, line: Line) => patch.model.boxes.get(line.box) as Box
const isPassThrough = (box: Box) => box.kind === 'stagebox' || box.kind === 'local' || box.kind === 'aux' || box.kind === 'multi'

/** The ports a square's rows run between, L first. */
function legsOf(model: MatrixModel, point: Pick<Point, 'from' | 'to' | 'role'> & { shape?: Point['shape'] }): { from: Line; fromPort: number; to: Line; toPort: number }[] {
  const from = model.lines.get(point.from) as Line
  const to = model.lines.get(point.to) as Line
  /* A stereo cable onto an empty multi line lands both sides on its one port (stage-multi-stereo-lines). */
  const oneLine = point.shape === 'stereo' && (from.line || to.line)
  const sides = (from.ports.length === 2 && to.ports.length === 2) || oneLine ? [0, 1] : [point.role === 'R' ? 1 : 0]
  return sides.map((side) => ({ from, fromPort: from.ports[side] ?? from.ports[0], to, toPort: to.ports[side] ?? to.ports[0] }))
}

export function makePatch(model: MatrixModel, points: Point[]): Patch {
  const units = new Map<string, Point[]>()
  const feeds = new Map<string, string>()
  const fed = new Map<string, string[]>()
  const feedsR = new Map<string, string>()
  const sides = new Map<string, 'L' | 'R'>()
  for (const point of points) {
    units.set(point.group, [...(units.get(point.group) ?? []), point])
    const legs = legsOf(model, point)
    legs.forEach((leg, i) => {
      const from = portKey(leg.from.kind, leg.from.ref, 'out', leg.fromPort)
      const to = portKey(leg.to.kind, leg.to.ref, 'in', leg.toPort)
      const side = legs.length === 2 ? (i === 0 ? 'L' : 'R') : point.role
      /* Both sides on one multi line share its port: L reads as the line, R is kept apart. */
      if (side === 'R' && feeds.has(to)) feedsR.set(to, from)
      else feeds.set(to, from)
      if (side && (model.boxes.get(leg.from.box) as Box).kind === 'multi') sides.set(to, side)
      fed.set(from, [...(fed.get(from) ?? []), to])
    })
  }
  return { model, points, units, feeds, fed, feedsR, sides }
}

const groupOf = (cable: PatchCable) => `c${cable.pair_id ?? cable.id}`

/** The stored cables as squares. A cable on a port nothing draws is left alone. */
export function readPatch(model: MatrixModel, cables: PatchCable[]): Patch {
  const groups = new Map<string, PatchCable[]>()
  for (const cable of cables) groups.set(groupOf(cable), [...(groups.get(groupOf(cable)) ?? []), cable])
  const points: Point[] = []
  for (const [group, rows] of groups) {
    const ends = rows.map((row) => ({
      row,
      from: model.lineAt.get(portKey(row.from_kind, row.from_id, 'out', row.from_port)),
      to: model.lineAt.get(portKey(row.to_kind, row.to_id, 'in', row.to_port)),
    }))
    if (ends.some((end) => !end.from || !end.to)) continue
    for (const { row, from, to } of ends) {
      if (!from || !to) continue
      const same = points.find((point) => point.group === group && point.from === from.id && point.to === to.id)
      if (same) {
        same.rows.push(row.id)
        continue
      }
      const stereo = from.shape !== 'mono' ? from : to
      const port = stereo === from ? row.from_port : row.to_port
      const whole = from.ports.length === 2 && to.ports.length === 2
      // A multi line carrying both sides is one port twice: the row's own pair says which side it is.
      const shared = stereo.ports.length === 2 && stereo.ports[0] === stereo.ports[1]
      const role = row.shape && !whole ? (stereo.role ?? (shared ? legRole(row) : port === stereo.ports[1] ? 'R' : 'L')) : undefined
      points.push({ id: `r${row.id}`, group, from: from.id, to: to.id, shape: row.shape ?? 'mono', role, item: row.cable_item_id, rows: [row.id] })
    }
  }
  return makePatch(model, points)
}

export function tableOf(model: MatrixModel, id: TableId): MatrixTable {
  return model.tables.find((table) => table.id === id) ?? model.tables[0]
}

/** Whether a square belongs to a table. */
export function inTable(patch: Patch, table: MatrixTable, point: Pick<Point, 'from' | 'to'>): boolean {
  const from = lineOf(patch, point.from)
  const to = lineOf(patch, point.to)
  return table.rows.some((box) => box.key === from.box) && table.cols.some((box) => box.key === to.box)
}

const tableWith = (patch: Patch, point: Pick<Point, 'from' | 'to'>) => patch.model.tables.find((table) => inTable(patch, table, point))

/** Whether a cable item can be picked for it, and so whether it is on the rental order. */
export function isBillable(patch: Patch, point: Pick<Point, 'from' | 'to'>): boolean {
  return !isCableless(patch.model.graph, lineOf(patch, point.from).kind, lineOf(patch, point.to).kind)
}

/* ---- names ---- */

/** Lines in a sentence: "Stagebox L 5–24", "ch 6, 8", "Kick In, Kick Out". */
export function rangeName(patch: Patch, ids: string[]): string {
  const byBox = new Map<string, Line[]>()
  for (const id of new Set(ids)) {
    const line = lineOf(patch, id)
    byBox.set(line.box, [...(byBox.get(line.box) ?? []), line])
  }
  return [...byBox]
    .map(([key, unsorted]) => {
      const box = patch.model.boxes.get(key) as Box
      const lines = unsorted.sort((a, b) => a.index - b.index)
      if (lines.length < 3 && lines[0].count === undefined) return lines.map((line) => line.name).join(', ')
      if (box.kind === 'sources') return plural(lines.length, 'source')
      if (box.kind === 'mixer') return plural(lines.length, 'output')
      if (box.kind === 'mixes') return `${box.name}, ${lines.length} mix${lines.length === 1 ? '' : 'es'}`
      if (lines.some((line) => line.count === undefined)) return `${box.name}, ${plural(lines.length, box.kind === 'desk' || box.kind === 'strips' ? 'channel' : 'jack')}`
      const runs: [number, number][] = []
      for (const line of lines) {
        const count = line.count as number
        const last = runs[runs.length - 1]
        if (last && (count === last[1] + 1 || count === last[1])) last[1] = count
        else runs.push([count, count])
      }
      const spans = runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ')
      return `${lines[0].lead ?? box.name} ${spans}`
    })
    .join(', ')
}

/** A whole cable: "Stagebox L 12 → ch 12 Bass clean". */
export function cableName(patch: Patch, points: Pick<Point, 'from' | 'to'>[]): string {
  const name = (ids: string[]) => {
    const unique = [...new Set(ids)]
    const first = lineOf(patch, unique[0])
    if (unique.length === 1) return first.name
    if (!first.pair) return rangeName(patch, unique)
    return first.count === undefined ? first.pair : `${rangeName(patch, unique)} ${first.pair}`
  }
  return `${name(points.map((point) => point.from))} → ${name(points.map((point) => point.to))}`
}

/* ---- following the signal ---- */

/**
 * The out port feeding an in port, and the side the walk carries on from it.
 * Arriving on R at a multi line carrying both sides takes R's leg.
 */
function feedOf(patch: Patch, key: string, role: 'L' | 'R' | undefined): [string | undefined, 'L' | 'R' | undefined] {
  const from = (role === 'R' && patch.feedsR.get(key)) || patch.feeds.get(key)
  return [from, patch.sides.get(key)]
}

/** The source or desk output a port carries, walking back. */
function originOfPort(patch: Patch, key: string, arrived?: 'L' | 'R'): Line | undefined {
  let at: string | undefined = key
  let role = arrived
  for (let depth = 0; at && depth < 32; depth++) {
    const line = patch.model.lineAt.get(at)
    if (!line) return undefined
    const box = boxOf(patch, line)
    if (line.dir === 'in') {
      ;[at, role] = feedOf(patch, at, role)
      continue
    }
    if (box.kind === 'sources' || box.kind === 'mixer') return line
    at = box.back(line.kind, portOf(at))
  }
  return undefined
}

const portOf = (key: string) => Number(key.slice(Math.max(key.lastIndexOf('>'), key.lastIndexOf('<')) + 1))
const keysOf = (line: Line) => line.ports.map((port) => portKey(line.kind, line.ref, line.dir, port))

export function originOf(patch: Patch, line: Line): Line | undefined {
  for (const key of keysOf(line)) {
    const found = originOfPort(patch, key)
    if (found) return found
  }
  return undefined
}

/** The channels a receiving line's signal reaches. */
function reached(patch: Patch, line: Line): Line[] {
  const found = new Set<Line>()
  const seen = new Set<string>()
  const walk = (key: string) => {
    if (seen.has(key)) return
    seen.add(key)
    const at = patch.model.lineAt.get(key)
    if (!at) return
    const box = boxOf(patch, at)
    if (box.kind === 'desk') {
      found.add(at)
      return
    }
    for (const out of box.forward(portOf(key))) for (const next of patch.fed.get(out) ?? []) walk(next)
  }
  keysOf(line).forEach(walk)
  return [...found]
}

const AMBER = '#f59e0b'
const NEUTRAL = '#a1a1aa'

/**
 * A square's colour: the channel it reaches, or the output it carries. Undefined
 * when it reaches none, which is drawn hollow; neutral where channels disagree.
 */
export function pointColor(patch: Patch, point: Pick<Point, 'from' | 'to'>): string | undefined {
  // A route is the tape of what it carries: the channel, or the mix that feeds.
  if (patch.model.graph === 'routing') return lineOf(patch, point.from).color || AMBER
  if (patch.model.graph === 'output') {
    const origin = originOf(patch, lineOf(patch, point.from))
    return origin && (origin.color || AMBER)
  }
  return oneColor(reached(patch, lineOf(patch, point.to)).map((line) => line.color || AMBER))
}

/** Several colours as one tape: the one they share, or neutral. */
export function oneColor(colors: string[]): string | undefined {
  const distinct = new Set(colors)
  return distinct.size === 0 ? undefined : distinct.size === 1 ? colors[0] : NEUTRAL
}

/** What a head says: the line's own name, or what is on the jack. */
export function headOf(patch: Patch, line: Line): { text: string; derived: boolean } {
  if (line.label !== undefined) return { text: line.label, derived: false }
  return { text: originOf(patch, line)?.label ?? '', derived: true }
}

/** The other lines a sending line feeds. */
export function feedNames(patch: Patch, from: string): string[] {
  return patch.points.filter((point) => point.from === from).map((point) => lineOf(patch, point.to).name)
}

/* ---- what can join ---- */

/** Why two lines can never be joined, in Flow's words. */
export function refusal(patch: Patch, from: Line, to: Line): string | undefined {
  const { graph, refuse } = patch.model
  if (refuse) return refuse(from, to)
  if (graph === 'routing') return undefined
  const rule = joinRefusal(graph, { kind: from.kind, direction: 'out', label: from.name }, { kind: to.kind, direction: 'in', label: to.name })
  if (rule) return rule
  if (from.shape === 'mono' && to.shape === 'jack' && from.line) return unfedLine(from.name)
  if (from.shape === 'mono' && to.shape === 'jack') {
    return `${from.name} is mono and ${to.name} is a stereo jack. A stereo jack takes a stereo cable from a stereo jack or a desk's stereo output; to feed it from mono, put a device between them.`
  }
  if (from.shape === 'pair' && to.shape === 'pair') return 'A stereo cable runs from a stereo jack or into one; two stereo channels are not joined by a cable.'
  return undefined
}

/** The other side of a desk pair. */
export function mateOf(patch: Patch, line: Line): Line {
  const box = boxOf(patch, line)
  return (line.dir === 'out' ? box.out : box.in)[line.index + (line.role === 'L' ? 1 : -1)]
}

/** The cables standing where these would land, leaving out squares that move themselves. */
function inTheWay(patch: Patch, landing: Pick<Point, 'from' | 'to'>[], moving: ReadonlySet<string> = new Set()): string[] {
  const groups = new Set<string>()
  for (const point of patch.points) {
    if (moving.has(point.id)) continue
    const into = lineOf(patch, point.to)
    /* A mix takes many sources, so only the same route stands in its way; landing there merges. */
    const taken = (leg: Pick<Point, 'from' | 'to'>) => point.to === leg.to && (!into.gathers || point.from === leg.from)
    if (landing.some((leg) => taken(leg) || (point.from === leg.from && !lineOf(patch, point.from).many))) groups.add(point.group)
  }
  return [...groups]
}

/* ---- side effects ---- */

export interface Effects {
  removed: string[]
  moved: string[]
  /** Channels and device inputs that get another source, or none. */
  changed: string[]
  /** Picked items that leave the rental order, with how many. */
  items: { id: number; count: number }[]
  /** What `changed` counts. */
  what: 'channel' | 'input'
  /** The cables that go, for marking them in the grid. */
  gone: string[]
}

export const hasEffects = (effects: Effects) => effects.removed.length + effects.moved.length + effects.changed.length + effects.items.length > 0

interface Heard {
  origin: Line
  /** The last thing the signal left before the desk's jacks: a source, a DI, an output. */
  via: Line
}

/** What a receiving line hears, behind the stageboxes, multis and desk jacks. */
function heard(patch: Patch, line: Line): (Heard & { key: string }) | undefined {
  for (const start of keysOf(line)) {
    let [at, role] = feedOf(patch, start, undefined)
    for (let depth = 0; at && depth < 32; depth++) {
      const from = patch.model.lineAt.get(at)
      if (!from) break
      const box = boxOf(patch, from)
      if (!isPassThrough(box)) {
        const origin = originOfPort(patch, at, role)
        return origin && { origin, via: from, key: `${origin.id} ${from.id}` }
      }
      const into = box.back(from.kind, portOf(at))
      ;[at, role] = into ? feedOf(patch, into, role) : [undefined, undefined]
    }
  }
  return undefined
}

const itemOf = (points: Point[] | undefined) => points?.find((point) => point.item !== undefined)?.item

/**
 * Everything a change does beyond the squares acted on. This one list decides
 * whether the matrix asks. `acted` are the squares the planner chose; `along`
 * those that follow them.
 */
export function sideEffects(before: Patch, after: Patch, acted: ReadonlySet<string> = new Set(), along: ReadonlySet<string> = new Set()): Effects {
  const next = new Map(after.points.map((point) => [point.id, point]))
  const had = new Set(before.points.map((point) => point.id))
  const added = after.points.filter((point) => !had.has(point.id))
  const gone = before.points.filter((point) => !next.has(point.id))

  /* A square joined again is not news. Into a mix, a route moved onto its twin merges; a cable
     moved onto another's square still took that cable's place, and is told. */
  const twin = (point: Point) => (lineOf(before, point.to).gathers ? after.points : added).some((other) => other.from === point.from && other.to === point.to)
  const unasked = gone.filter((point) => !acted.has(point.id) && !twin(point))
  const removed = [...new Set(unasked.map((point) => point.group))].map((group) => cableName(before, unasked.filter((point) => point.group === group)))

  const items = new Map<number, number>()
  for (const [group, points] of before.units) {
    const item = itemOf(points)
    if (item !== undefined && itemOf(after.units.get(group)) !== item) items.set(item, (items.get(item) ?? 0) + 1)
  }

  const moved: string[] = []
  const followers = before.points.filter((point) => along.has(point.id) && next.has(point.id))
  for (const end of ['from', 'to'] as const) {
    for (const table of before.model.tables) {
      const shifted = followers.filter((point) => next.get(point.id)?.[end] !== point[end] && tableWith(before, point) === table)
      if (shifted.length === 0) continue
      moved.push(
        `${plural(countCables(shifted), table.noun)}, ${rangeName(before, shifted.map((point) => point[end]))} → ${rangeName(before, shifted.map((point) => (next.get(point.id) as Point)[end]))}`,
      )
    }
  }

  /* The ends acted on are the action itself; what is told is every other line's news. */
  const own = new Set([...gone, ...added].map((point) => point.to))
  for (const point of before.points) {
    const now = next.get(point.id)
    if (now && now.to !== point.to) own.add(point.to).add(now.to)
  }
  const changed: string[] = []
  let what: Effects['what'] = 'channel'
  const listeners = [...before.model.boxes.values()].filter((box) => box.kind === 'desk' || box.kind === 'device').sort((a, b) => Number(a.kind !== 'desk') - Number(b.kind !== 'desk'))
  for (const box of listeners) {
    for (const line of box.in) {
      if (own.has(line.id)) continue
      const was = heard(before, line)
      if (!was) continue
      const is = heard(after, line)
      if (is?.key === was.key) continue
      if (box.kind !== 'desk') what = 'input'
      /* The same source by another way is told by the way, not by its name twice. */
      const name = (a: Heard, b: Heard) => (a.origin === b.origin ? a.via.name : (a.origin.label ?? a.origin.name))
      changed.push(is ? `${line.name} gets ${name(is, was)} instead of ${name(was, is)}` : `${line.name} loses ${was.origin.label ?? was.origin.name}`)
    }
  }
  return { removed, moved, changed, items: [...items].map(([id, count]) => ({ id, count })), what, gone: [...new Set(gone.map((point) => point.group))] }
}

/** The effects in one clause, for the line while a block is held. */
export function briefEffects(effects: Effects): string {
  const parts: string[] = []
  if (effects.removed.length > 0) parts.push(`removes ${effects.removed.length < 3 ? effects.removed.join(' and ') : `${effects.removed.length} others`}`)
  if (effects.changed.length > 0) parts.push(effects.changed.length === 1 ? effects.changed[0] : `${effects.changed.length} ${effects.what}s change source`)
  if (effects.moved.length > 0 && parts.length === 0) parts.push(`moves ${effects.moved.join(' and ')}`)
  if (parts.length === 0) parts.push('the rental order changes')
  return parts.join('; ')
}

/* ---- actions ---- */

export interface Change {
  next: Patch
  effects: Effects
  /** New squares, to draw while the question is open. */
  legs?: NewPoint[]
}

const without = (patch: Patch, groups: ReadonlySet<string>) => patch.points.filter((point) => !groups.has(point.group))

/**
 * New cables, each a list of one or two legs. `onto` lands a leg on a Y that is
 * already there, which keeps its cable and its item.
 */
export function patchPoints(patch: Patch, cables: NewPoint[][], onto?: string): Change {
  const legs = cables.flat()
  const mine = onto ? (patch.units.get(onto) ?? []) : []
  const kept = without(patch, new Set(inTheWay(patch, legs, new Set(mine.map((point) => point.id)))))
  const added = cables.flatMap((cable, n) =>
    cable.map((leg, i): Point => ({ ...leg, id: `n${n}.${i}`, group: onto ?? `n${n}`, item: onto ? itemOf(mine) : undefined, rows: [] })),
  )
  const next = makePatch(patch.model, [...kept, ...added])
  return { next, effects: sideEffects(patch, next), legs }
}

/** Takes cables out whole. The squares named are what the planner chose. */
export function unpatchPoints(patch: Patch, ids: ReadonlySet<string>): Change {
  const groups = new Set(patch.points.filter((point) => ids.has(point.id)).map((point) => point.group))
  const next = makePatch(patch.model, without(patch, groups))
  return { next, effects: sideEffects(patch, next, ids) }
}

/** Gives every cable of these that can have one the same item; the loss is the old ones. */
export function pickItem(patch: Patch, groups: ReadonlySet<string>, item: number | undefined): Change {
  const next = makePatch(
    patch.model,
    patch.points.map((point) => (groups.has(point.group) && isBillable(patch, point) ? { ...point, item } : point)),
  )
  return { next, effects: sideEffects(patch, next) }
}

/**
 * One side of a landed stereo channel put on another jack: both legs as they
 * would be. 'same' when the other side is already on that jack.
 */
export function changeSide(patch: Patch, line: Line, from: string): NewPoint[] | 'same' | undefined {
  const point = patch.points.find((other) => other.to === line.id)
  const unit = point ? (patch.units.get(point.group) ?? []) : []
  if (!point || point.shape !== 'y' || unit.length !== 2) return undefined
  if (unit.some((other) => other.to !== line.id && other.from === from)) return 'same'
  return unit
    .map((other): NewPoint => ({ from: other.to === line.id ? from : other.from, to: other.to, shape: 'y', role: other.role }))
    .sort((a) => (a.role === 'L' ? -1 : 1))
}

/* ---- moving a block ---- */

export interface Move {
  end: 'from' | 'to'
  by: number
  /** The box a drag carries the block to; its own box otherwise. */
  box?: string
  /** A drag that is over a box the whole block does not fit on yet. */
  over?: string
}

export interface Plan {
  /** Why it cannot land, if it cannot. */
  bad?: string
  badIds: Set<string>
  /** Where the block's squares go; `off` is past the last line. */
  moved: (Point & { off?: boolean })[]
  /** Where the squares on the other side of its jacks go, when they come along. */
  extra: Point[]
  /** Those squares, whether or not they come along. */
  behind: Point[]
  way: string[]
}

export const isMoved = (move: Move) => move.by !== 0 || move.box !== undefined

const sideOf = (box: Box, end: 'from' | 'to') => (end === 'from' ? box.out : box.in)

/** The squares on the other side of the jacks a block sits on. */
export function behindBlock(patch: Patch, groups: ReadonlySet<string>, end: 'from' | 'to'): Point[] {
  const other = end === 'from' ? 'to' : 'from'
  const ports = new Set<string>()
  for (const point of patch.points) {
    if (!groups.has(point.group)) continue
    const line = lineOf(patch, point[end])
    if (isPassThrough(boxOf(patch, line))) for (const port of line.ports) ports.add(portKey(line.kind, line.ref, end === 'from' ? 'in' : 'out', port))
  }
  return patch.points.filter((point) => !groups.has(point.group) && keysOf(lineOf(patch, point[other])).some((key) => ports.has(key)))
}

export function planMove(patch: Patch, groups: ReadonlySet<string>, move: Move, along: boolean): Plan {
  const { end } = move
  const other = end === 'from' ? 'to' : 'from'
  const mine = patch.points.filter((point) => groups.has(point.group))
  const badIds = new Set<string>()
  const moved: Plan['moved'] = []
  let bad: string | undefined
  if (move.box && new Set(mine.map((point) => lineOf(patch, point[end]).box)).size > 1) {
    bad = 'This block has ends on more than one box, so it cannot be carried to another one. Move each box’s part by itself.'
  }
  const landing = (line: Line): Line | undefined => sideOf(patch.model.boxes.get(move.box ?? line.box) as Box, end)[line.index + move.by]
  for (const point of mine) {
    const line = lineOf(patch, point[end])
    const target = landing(line)
    if (!target) {
      const box = patch.model.boxes.get(move.box ?? line.box) as Box
      const lines = sideOf(box, end)
      const last = move.by > 0 || move.box ? lines[lines.length - 1] : lines[0]
      const over = move.over ? patch.model.boxes.get(move.over)?.name : undefined
      bad ??= over
        ? `This would run from ${boxOf(patch, line).name} into ${over}. Drag on until the whole block is on ${over}.`
        : `${box.name} ends at ${last.num ? `${box.kind === 'desk' ? 'ch ' : ''}${last.num}` : last.name}, so ${cableName(patch, patch.units.get(point.group) ?? [point])} has nowhere to go.`
      badIds.add(point.id)
      moved.push({ ...point, off: true })
      continue
    }
    if (target.shape !== line.shape || target.role !== line.role) {
      badIds.add(point.id)
      const table = tableWith(patch, point)
      if (target.shape === 'pair' && line.shape === 'pair') bad ??= `${line.pair} moves as L and R together, and that step would put its ${line.role} on ${target.label}.`
      else if (target.shape === 'pair') bad ??= `${target.name} is one side of a stereo ${target.kind === 'mixer' ? 'output' : 'channel'}. ${target.pair} takes L and R together, so a mono ${table?.noun ?? 'cable'} cannot land there.`
      else if (target.shape === 'jack') bad ??= (end === 'to' ? refusal(patch, lineOf(patch, point.from), target) : undefined) ?? `${target.name} is a stereo jack.`
      else bad ??= `${line.pair ?? line.name} is stereo and ${target.name} is mono. The pair moves as one and does not split.`
    } else {
      const no = refusal(patch, end === 'from' ? target : lineOf(patch, point.from), end === 'to' ? target : lineOf(patch, point.to))
      if (no) {
        badIds.add(point.id)
        bad ??= no
      }
    }
    moved.push({ ...point, [end]: target.id })
  }

  const behind = behindBlock(patch, groups, end)
  const extra: Point[] = []
  if (along && isMoved(move)) {
    const jacks = mine.map((point) => lineOf(patch, point[end]))
    for (const point of behind) {
      const line = lineOf(patch, point[other])
      /* By port and not by place: the two sides of a box need not have the same jacks. */
      const jack = jacks.find((mate) => mate.ref === line.ref && mate.kind === line.kind && mate.ports.some((port) => line.ports.includes(port)))
      const target = jack && landing(jack)
      if (!jack || !target) continue
      const shift = target.ports[0] - jack.ports[0]
      const follow = patch.model.lineAt.get(portKey(target.kind, target.ref, line.dir, line.ports[0] + shift))
      if (!follow || follow.shape !== line.shape || follow.ports[0] !== line.ports[0] + shift) {
        bad ??= `The other side of ${jack.name} cannot follow it to ${target.name}, because the jacks there are not alike.`
        badIds.add(point.id)
        continue
      }
      extra.push({ ...point, [other]: follow.id })
    }
  }
  const landed = [...moved.filter((point) => !point.off), ...extra]
  const way = isMoved(move) ? inTheWay(patch, landed, new Set(landed.map((point) => point.id))) : []
  return { bad, badIds, moved, extra, behind, way }
}

/** The patch a plan leaves. `unasked` are squares of the block outside the box drawn over it. */
export function applyPlan(patch: Patch, plan: Plan, unasked: ReadonlySet<string> = new Set()): Change {
  const to = new Map([...plan.moved, ...plan.extra].map((point) => [point.id, point]))
  const way = new Set(plan.way)
  const next = makePatch(
    patch.model,
    patch.points
      .filter((point) => !way.has(point.group))
      .map((point): Point => {
        const at = to.get(point.id)
        if (!at) return point
        const landed = { ...point, from: at.from, to: at.to }
        /* A run that becomes a multi's own tail has no cable left to bill. */
        return isBillable(patch, landed) ? landed : { ...landed, item: undefined }
      }),
  )
  const acted = new Set(plan.moved.filter((point) => !unasked.has(point.id)).map((point) => point.id))
  return { next, effects: sideEffects(patch, next, acted, new Set([...plan.extra.map((point) => point.id), ...unasked])) }
}

/** The next step the same way that lands, if there is one before the box ends. */
export function nextFit(patch: Patch, groups: ReadonlySet<string>, move: Move, along: boolean): number | undefined {
  const step = Math.sign(move.by || 1)
  for (let by = move.by + step; ; by += step) {
    const plan = planMove(patch, groups, { end: move.end, by }, along)
    if (!plan.bad) return by
    if (plan.moved.some((point) => point.off)) return undefined
  }
}

/** The first channel that goes wrong if the other side stays: " Without them, ch 5 gets Tom 1." */
export function missedAlong(patch: Patch, plan: Plan, move: Move): string {
  const first = plan.moved.find((point) => !point.off)
  if (!first || move.box) return ''
  const target = lineOf(patch, first.to)
  const listener = reached(patch, target)[0] ?? (boxOf(patch, target).kind === 'device' ? target : undefined) ?? (patch.model.graph === 'output' ? firstDevice(patch, target) : undefined)
  const source = originOf(patch, lineOf(patch, first.from))
  return listener && source ? ` Without them, ${listener.name} gets ${source.label ?? source.name}.` : ''
}

function firstDevice(patch: Patch, line: Line): Line | undefined {
  for (const out of keysOf(line).flatMap((key) => boxOf(patch, line).forward(portOf(key)))) {
    const next = patch.fed.get(out)?.[0]
    if (next) return patch.model.lineAt.get(next)
  }
  return undefined
}

/* ---- saving ---- */

export interface CableBatch {
  seen: PatchCable[]
  remove: number[]
  set: PatchCable[]
  add: { shape: '' | 'stereo' | 'y'; legs: Pick<PatchCable, 'from_kind' | 'from_id' | 'from_port' | 'to_kind' | 'to_id' | 'to_port'>[]; cable_item_id?: number }[]
}

/**
 * A patch as rows again. Cables the matrix does not draw are carried over as they
 * were, and a new row has a negative id until the server gives it one.
 */
export function writePatch(patch: Patch, drawn: Patch, cables: PatchCable[]): PatchCable[] {
  const byId = new Map(cables.map((cable) => [cable.id, cable]))
  const known = new Set(drawn.points.flatMap((point) => point.rows))
  const out = cables.filter((cable) => !known.has(cable.id))
  let fresh = 0
  for (const points of patch.units.values()) {
    const whole = points.every((point) => point.rows.length > 0)
    const order = whole ? points : [...points].sort((a, b) => Number(a.role === 'R') - Number(b.role === 'R'))
    let pair: number | undefined
    for (const point of order) {
      legsOf(patch.model, point).forEach((leg, i) => {
        const was = whole ? byId.get(point.rows[i]) : undefined
        const id = was?.id ?? --fresh
        if (!was && point.shape !== 'mono') pair ??= id
        out.push({
          id,
          event_id: was?.event_id ?? cables[0]?.event_id ?? 0,
          from_kind: leg.from.kind as PatchCable['from_kind'],
          from_id: leg.from.ref,
          from_port: leg.fromPort,
          to_kind: leg.to.kind as PatchCable['to_kind'],
          to_id: leg.to.ref,
          to_port: leg.toPort,
          cable_item_id: point.item,
          pair_id: was ? was.pair_id : pair,
          shape: point.shape === 'mono' ? undefined : point.shape,
        })
      })
    }
  }
  return out
}

const ENDS = ['from_kind', 'from_id', 'from_port', 'to_kind', 'to_id', 'to_port'] as const
const sameCable = (a: PatchCable, b: PatchCable) =>
  ENDS.every((key) => a[key] === b[key]) && (a.cable_item_id ?? null) === (b.cable_item_id ?? null) && (a.pair_id ?? null) === (b.pair_id ?? null) && (a.shape ?? null) === (b.shape ?? null)

/** Whether two lists hold the same cables. */
export function samePatch(a: PatchCable[], b: PatchCable[]): boolean {
  if (a.length !== b.length) return false
  const byId = new Map(a.map((cable) => [cable.id, cable]))
  return b.every((cable) => {
    const was = byId.get(cable.id)
    return was !== undefined && sameCable(was, cable)
  })
}

/**
 * The batch that turns one list of cables into the other. A cable keeps its rows
 * while it has the same ones; otherwise it is taken out and added whole.
 */
export function cableChanges(before: PatchCable[], after: PatchCable[]): CableBatch {
  const group = (cables: PatchCable[]) => {
    const groups = new Map<string, PatchCable[]>()
    for (const cable of cables) groups.set(groupOf(cable), [...(groups.get(groupOf(cable)) ?? []), cable])
    return groups
  }
  const was = group(before)
  const byId = new Map(before.map((cable) => [cable.id, cable]))
  const batch: CableBatch = { seen: before, remove: [], set: [], add: [] }
  const kept = new Set<string>()
  for (const [key, rows] of group(after)) {
    const old = was.get(key)
    if (old && old.length === rows.length && rows.every((row) => old.some((other) => other.id === row.id))) {
      kept.add(key)
      batch.set.push(...rows.filter((row) => !sameCable(byId.get(row.id) as PatchCable, row)))
      continue
    }
    batch.add.push({
      shape: rows[0].shape ?? '',
      cable_item_id: rows[0].cable_item_id,
      legs: rows.map((row) => ({ from_kind: row.from_kind, from_id: row.from_id, from_port: row.from_port, to_kind: row.to_kind, to_id: row.to_id, to_port: row.to_port })),
    })
  }
  for (const [key, rows] of was) if (!kept.has(key)) batch.remove.push(...rows.map((row) => row.id))
  return batch
}

/** The cables a save made, so that one item can be picked for all of them. */
export function newGroups(before: PatchCable[], after: PatchCable[]): string[] {
  const had = new Set(before.map(groupOf))
  return [...new Set(after.map(groupOf))].filter((group) => !had.has(group))
}
